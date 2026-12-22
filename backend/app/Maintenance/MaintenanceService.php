<?php

namespace App\Maintenance;

use App\Models\Device;
use App\Models\Incident;
use App\Models\MaintenanceRecord;
use App\Models\User;
use App\Policies\MaintenanceRecordPolicy;
use App\Role;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class MaintenanceService
{
    public function __construct(private MaintenanceRecordPolicy $policy) {}

    public static function utc(string $value): string
    {
        $utc = CarbonImmutable::parse($value)->utc();
        if ($utc->year < 1000 || $utc->year > 9999) {
            throw ValidationException::withMessages(['date' => 'Outside the supported date range.']);
        }

        return $utc->toDateTimeString();
    }

    public function save(User $actor, ?int $id, array $data): int
    {
        // Discover lock targets before opening the transaction. A stale revision invalidates this snapshot.
        $old = $id ? MaintenanceRecord::visible($actor)->findOrFail($id) : null;

        return DB::transaction(function () use ($actor, $old, $data, $id) {
            $devices = Device::withTrashed()->whereIn('id', array_filter([$old?->device_id, $data['device_id'] ?? null]))
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $people = User::whereIn('id', array_filter([$actor->id, $old?->assignee_id, $data['assignee_id'] ?? null]))
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $user = $people->get($actor->id);
            abort_unless($user?->is_active, 403);
            $action = $data['action'] ?? 'create';
            if ($id) {
                $record = MaintenanceRecord::visible($user)->lockForUpdate()->findOrFail($id);
                abort_unless($this->policy->permits($user, $record, $action), 403);
                abort_if($old->revision !== $record->revision || $record->revision !== $data['revision'], 409, 'Revision changed. Reload before retrying.');
                $archived = $devices->get($record->device_id)->trashed();
                abort_unless(in_array($action, $this->policy->transitions($record, $archived), true), 409, 'Action unavailable in the current state.');
            } else {
                abort_unless($this->policy->create($user), 403);
                $record = new MaintenanceRecord;
                $record->creator_id = $user->id;
                $record->state = 'scheduled';
            }

            if (in_array($action, ['create', 'edit'], true)) {
                if (! $devices->get($data['device_id']) || $devices[$data['device_id']]->trashed()) {
                    throw ValidationException::withMessages(['device_id' => 'Choose an active device.']);
                }
                if (isset($data['incident_id']) && ! Incident::visible($user)->where('device_id', $data['device_id'])->lockForUpdate()->find($data['incident_id'])) {
                    throw ValidationException::withMessages(['incident_id' => 'Choose an incident for this device.']);
                }
                $record->fill(array_intersect_key($data, array_flip(MaintenanceRecord::PLANNING)));
                $record->planned_start = self::utc($data['planned_start']);
                $record->planned_end = self::utc($data['planned_end']);
                if ($record->planned_end <= $record->planned_start) {
                    throw ValidationException::withMessages(['planned_end' => 'End must follow start.']);
                }
            }

            if (isset($data['assignee_id'])) {
                $record->assignee_id = $data['assignee_id'];
            }
            if ($record->assignee_id && in_array($action, ['assign', 'create', 'edit', 'start'], true)) {
                $staff = $people->get($record->assignee_id);
                if (! $staff?->is_active || $staff->role !== Role::Support) {
                    throw ValidationException::withMessages(['assignee_id' => 'Choose active IT Support Staff.']);
                }
            }
            $this->transition($record, $user, $action, $data['note'] ?? null);
            if (in_array($action, ['create', 'edit', 'assign', 'return', 'start'], true)) {
                $this->checkAvailability($record);
            }

            $changes = [];
            foreach ([...MaintenanceRecord::PLANNING, 'assignee_id'] as $key) {
                if ($record->isDirty($key)) {
                    $changes[$key] = [$record->getOriginal($key), $record->$key];
                }
            }
            abort_if(! $changes && in_array($action, ['assign', 'edit'], true), 409, 'Nothing changed.');
            $record->revision = ($old?->revision ?? 0) + 1;
            $record->save();
            DB::table('maintenance_events')->insert(['maintenance_id' => $record->id, 'actor_id' => $user->id,
                'revision' => $record->revision, 'action' => $action, 'previous_state' => $old?->state, 'state' => $record->state,
                'changes' => json_encode($changes, JSON_THROW_ON_ERROR), 'note' => $data['note'] ?? null, 'created_at' => now()]);

            return $record->id;
        }, 3);
    }

    private function checkAvailability(MaintenanceRecord $record): void
    {
        // Locking read sees the latest committed booking even under MariaDB REPEATABLE READ.
        $overlap = MaintenanceRecord::whereIn('state', MaintenanceRecord::ACTIVE)
            ->when($record->exists, fn ($q) => $q->whereKeyNot($record->id))
            ->where('planned_start', '<', $record->planned_end)->where('planned_end', '>', $record->planned_start)
            ->where(function ($q) use ($record) {
                $q->where('device_id', $record->device_id);
                if ($record->assignee_id) {
                    $q->orWhere('assignee_id', $record->assignee_id);
                }
            })->lockForUpdate()->first(['id']);
        abort_if($overlap !== null, 409, 'Device or technician already booked during this window.');
    }

    private function transition(MaintenanceRecord $record, User $user, string $action, ?string $note): void
    {
        switch ($action) {
            case 'start':
                abort_if(! $record->assignee_id || $record->planned_start > now()->toDateTimeString(), 409, 'Assign a technician and wait for the planned start.');
                $record->started_at = now();
                $record->state = 'in_progress';
                break;
            case 'complete':
                $record->state = 'awaiting_verification';
                $record->result = $note;
                $record->submitted_by = $user->id;
                $record->finished_at = now();
                break;
            case 'verify':
                $record->state = 'verified';
                $record->verified_by = $user->id;
                $record->verified_at = now();
                break;
            case 'return':
                $record->state = 'in_progress';
                $record->result = $record->submitted_by = $record->finished_at = null;
                break;
            case 'cancel':
                $record->state = 'cancelled';
        }
    }
}
