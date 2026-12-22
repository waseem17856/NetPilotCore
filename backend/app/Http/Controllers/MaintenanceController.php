<?php

namespace App\Http\Controllers;

use App\Http\Requests\MaintenanceRequest;
use App\Maintenance\MaintenanceService;
use App\Models\Device;
use App\Models\Incident;
use App\Models\MaintenanceRecord;
use App\Models\User;
use App\Policies\MaintenanceRecordPolicy;
use App\Role;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class MaintenanceController
{
    private const BUCKETS = ['upcoming', 'in_progress', 'overdue', 'awaiting_verification'];

    private const PAGE = 'integer|between:1,100000';

    private const ID = 'integer|between:1,9007199254740991';

    public function __construct(private MaintenanceRecordPolicy $policy) {}

    private function filters(Request $request, array $rules): array
    {
        abort_if(array_diff_key($request->all(), $rules), 422, 'Unexpected fields.');

        return $request->validate($rules);
    }

    private function pattern(string $search): string
    {
        return '%'.strtr($search, ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
    }

    public function index(Request $request): array
    {
        $data = $this->filters($request, ['page' => self::PAGE, 'search' => 'nullable|string|max:150', 'device_id' => self::ID, 'assignee_id' => self::ID,
            'state' => 'string|in:scheduled,in_progress,awaiting_verification,verified,cancelled', 'priority' => 'string|in:low,medium,high,critical',
            'type' => 'string|in:preventive,corrective', 'bucket' => 'string|in:'.implode(',', self::BUCKETS),
            'from' => MaintenanceRequest::timeRule(), 'to' => MaintenanceRequest::timeRule()]);
        $query = MaintenanceRecord::visible($request->user())->with(['device', 'assignee']);
        foreach (['device_id', 'assignee_id', 'state', 'priority', 'type'] as $field) {
            if (isset($data[$field])) {
                $query->where($field, $data[$field]);
            }
        }
        if (isset($data['bucket'])) {
            $query->bucket($data['bucket']);
        }
        if (isset($data['from'])) {
            $query->where('planned_end', '>', MaintenanceService::utc($data['from']));
        }
        if (isset($data['to'])) {
            $query->where('planned_start', '<', MaintenanceService::utc($data['to']));
        }
        if (isset($data['from'],$data['to']) && MaintenanceService::utc($data['from']) >= MaintenanceService::utc($data['to'])) {
            throw ValidationException::withMessages(['to' => 'End must follow start.']);
        }
        if (isset($data['search'])) {
            $query->where(function ($q) use ($data) {
                $q->whereRaw("title LIKE ? ESCAPE '!'", [$this->pattern($data['search'])]);
                if (preg_match('/^MNT-([1-9]\d{0,17})$/iD', $data['search'], $match)) {
                    $q->orWhere('id', $match[1]);
                }
            });
        }
        $page = $query->orderBy('planned_start')->orderBy('id')->paginate(12);

        return ['items' => $page->getCollection()->map(fn ($record) => $this->summary($record)),
            'pages' => $page->lastPage(), 'total' => $page->total(), 'manage' => $this->policy->create($request->user())];
    }

    private function summary(MaintenanceRecord $record): array
    {
        return $record->only(['id', 'revision', 'title', 'state', 'priority', 'type', 'device_id', 'assignee_id', 'planned_start', 'planned_end']) +
            ['reference' => 'MNT-'.$record->id, 'device' => $record->device->name, 'archived' => $record->device->trashed(),
                'assignee' => $record->assignee?->name, 'overdue' => in_array($record->state, MaintenanceRecord::ACTIVE, true) && $record->planned_end < now()->toDateTimeString()];
    }

    public function stats(Request $request): array
    {
        $this->filters($request, []);
        $counts = [];
        foreach (self::BUCKETS as $bucket) {
            $counts[$bucket] = MaintenanceRecord::visible($request->user())->bucket($bucket)->count();
        }

        return $counts;
    }

    public function options(Request $request): array
    {
        abort_unless($this->policy->create($request->user()), 403);
        $data = $this->filters($request, ['device_id' => self::ID, 'search' => 'nullable|string|max:150', 'kind' => 'required|string|in:devices,staff,incidents', 'page' => self::PAGE]);
        $incident = $data['kind'] === 'incidents';
        $column = $incident ? 'reference' : 'name';
        $query = match ($data['kind']) {
            'devices' => Device::query(),
            'staff' => User::where('is_active', true)->where('role', Role::Support),
            'incidents' => Incident::visible($request->user())->where('device_id', $data['device_id'] ?? 0),
        };
        if (isset($data['search'])) {
            $query->whereRaw("$column LIKE ? ESCAPE '!'", [$this->pattern($data['search'])]);
        }
        $page = $query->orderBy($column)->orderBy('id')->paginate(25, ['id', $column]);

        return ['items' => $page->items(), 'pages' => $page->lastPage()];
    }

    public function show(Request $request, int $id): array
    {
        $this->filters($request, ['page' => self::PAGE]);
        $user = $request->user();
        $record = MaintenanceRecord::visible($user)->findOrFail($id);
        $summary = $this->summary($record);
        $incident = $record->incident_id ? Incident::visible($user)->where('device_id', $record->device_id)->find($record->incident_id, ['id', 'reference']) : null;
        $events = DB::table('maintenance_events as e')->join('users as u', 'u.id', '=', 'e.actor_id')
            ->whereIn('maintenance_id', MaintenanceRecord::visible($user)->whereKey($id)->select('id'))
            ->orderByDesc('revision')->paginate(10, ['e.action', 'e.revision', 'e.state', 'e.previous_state', 'e.created_at', 'e.note', 'e.changes', 'u.name as actor', 'e.actor_id']);
        foreach ($events as $event) {
            $changes = json_decode($event->changes, true, flags: JSON_THROW_ON_ERROR);
            // Never disclose historical incident identifiers, including after reassignment.
            unset($changes['incident_id']);
            $event->changes = $changes;
        }
        $actions = array_filter($this->policy->transitions($record, $summary['archived']), fn ($action) => $this->policy->permits($user, $record, $action));
        if (! $record->assignee?->is_active || $record->assignee->role !== Role::Support || $record->planned_start > now()->toDateTimeString()) {
            $actions = array_diff($actions, ['start']);
        }

        return $summary + $record->only(['description', 'creator_id', 'started_at', 'finished_at', 'result', 'submitted_by', 'verified_at', 'verified_by']) +
            ['incident' => $incident, 'actions' => array_values($actions), 'events' => $events->items(), 'pages' => $events->lastPage()];
    }

    public function write(MaintenanceRequest $request, MaintenanceService $service, ?int $id = null)
    {
        $key = $service->save($request->user(), $id, $request->validated());

        return response()->json(['id' => $key], $id ? 200 : 201);
    }
}
