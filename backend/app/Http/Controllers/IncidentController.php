<?php

namespace App\Http\Controllers;

use App\Models\Alert;
use App\Models\Device;
use App\Models\Incident;
use App\Models\User;
use App\Role;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

class IncidentController
{
    private const PRIORITY = 'string|in:low,medium,high,critical';

    private const ID = 'integer|min:1|max:9007199254740991';

    private const DETAILS = [
        'title' => 'required|string|max:160',
        'description' => 'required|string|max:5000',
        'priority' => 'required|'.self::PRIORITY,
    ];

    private function input(Request $request, array $rules): array
    {
        abort_if((bool) array_diff_key($request->all(), $rules), 422, 'Unexpected fields.');

        return $request->validate($rules);
    }

    private function listing(Request $request)
    {
        return Incident::visible($request->user())
            ->leftJoin('users', 'users.id', '=', 'incidents.assignee_id')
            ->leftJoin('devices', 'devices.id', '=', 'incidents.device_id')
            ->leftJoin('alerts', 'alerts.id', '=', 'incidents.alert_id')
            ->select('incidents.*', 'users.name as assignee', 'devices.name as device', 'devices.deleted_at as archived_at', 'alerts.source', 'alerts.address');
    }

    public function index(Request $request)
    {
        $data = $this->input($request, [
            'page' => 'integer|between:1,1000000', 'search' => 'nullable|string|max:100',
            'state' => 'string|in:open,in_progress,resolved,closed', 'priority' => self::PRIORITY,
        ]);
        $query = $this->listing($request);
        foreach (['state', 'priority'] as $field) {
            if (isset($data[$field])) {
                $query->where("incidents.$field", $data[$field]);
            }
        }
        if (isset($data['search'])) {
            $term = '%'.$data['search'].'%';
            $query->where(fn ($q) => $q->whereLike('reference', $term)->orWhereLike('title', $term)
                ->orWhereLike('incidents.description', $term)->orWhereLike('devices.name', $term)->orWhereLike('users.name', $term));
        }

        return $query->orderByDesc('incidents.updated_at')->orderByDesc('incidents.id')->paginate(10);
    }

    public function stats(Request $request): array
    {
        $this->input($request, []);

        return Incident::visible($request->user())->selectRaw('state, count(*) as total')->groupBy('state')
            ->pluck('total', 'state')->all() + array_fill_keys(['open', 'in_progress', 'resolved', 'closed'], 0);
    }

    public function options(Request $request): array
    {
        Gate::authorize('manage-incidents');
        $data = $this->input($request, ['alert_id' => self::ID]);

        return [
            'staff' => User::where('is_active', true)->where('role', Role::Support)->orderBy('name')->get(['id', 'name']),
            'devices' => Device::orderBy('name')->get(['id', 'name']),
            'alert' => isset($data['alert_id']) ? Alert::findOrFail($data['alert_id'], ['id', 'address', 'source']) : null,
        ];
    }

    public function show(Request $request, int $id): array
    {
        $this->input($request, []);
        $incident = $this->listing($request)->findOrFail($id);
        $timeline = DB::table('incident_updates as u')->join('users', 'users.id', '=', 'u.actor_id')
            ->whereIn('incident_id', Incident::visible($request->user())->whereKey($id)->select('id'))
            ->orderBy('u.id')->get(['u.*', 'users.name as actor']);
        foreach ($timeline as $entry) {
            $entry->changes = json_decode($entry->changes);
        }

        return compact('incident', 'timeline');
    }

    public function store(Request $request)
    {
        Gate::authorize('manage-incidents');
        $data = $this->input($request, self::DETAILS + ['device_id' => self::ID, 'alert_id' => self::ID]);

        return DB::transaction(function () use ($request, $data) {
            if (isset($data['alert_id'])) {
                abort_if(isset($data['device_id']), 422, 'The alert determines the device.');
                $alert = Alert::lockForUpdate()->findOrFail($data['alert_id']);
                abort_if(Incident::where('alert_id', $alert->id)->exists(), 409, 'This alert already has an incident.');
                $data['device_id'] = $alert->device_id;
            } elseif (isset($data['device_id'])) {
                Device::lockForUpdate()->findOrFail($data['device_id']);
            }
            $incident = new Incident;
            $incident->record($request->user(), 'create', $data + ['reference' => 'INC-'.Str::ulid(), 'state' => 'open']);

            return response()->json($incident, 201);
        }, 3);
    }

    public function update(Request $request, int $id)
    {
        return DB::transaction(function () use ($request, $id) {
            $incident = Incident::visible($request->user())->lockForUpdate()->findOrFail($id);
            $action = $request->validate(['action' => 'required|string|in:assign,edit,comment,progress,resolve,verify,close,reopen'])['action'];
            if (in_array($action, ['assign', 'edit'])) {
                Gate::authorize('manage-incidents');
            }
            if (in_array($action, ['verify', 'close', 'reopen'])) {
                Gate::authorize('administer');
            }
            $rules = match ($action) {
                'assign' => ['assignee_id' => 'required|'.self::ID],
                'edit' => self::DETAILS,
                'comment','resolve','reopen' => ['note' => 'required|string|max:5000'],
                default => [],
            };
            $data = $this->input($request, ['action' => 'required'] + $rules);
            unset($data['action']);
            $allowed = match ($action) {
                'progress' => $incident->state === 'open',
                'resolve' => $incident->state === 'in_progress',
                'verify' => $incident->state === 'resolved' && ! $incident->verified_at,
                'close' => $incident->state === 'resolved' && $incident->verified_at,
                'reopen' => in_array($incident->state, ['resolved', 'closed']),
                'comment' => $incident->state !== 'closed',
                default => in_array($incident->state, ['open', 'in_progress']),
            };
            abort_unless($allowed, 409, 'This action is unavailable in the current state.');
            if ($action === 'assign') {
                $staff = User::lockForUpdate()->find($data['assignee_id']);
                abort_unless($staff?->is_active && $staff->role === Role::Support, 422, 'Choose active IT Support Staff.');
                $data['assignee_id'] = $staff->id;
            }
            $values = match ($action) {
                'progress' => ['state' => 'in_progress'],
                'resolve' => ['state' => 'resolved', 'resolution' => $data['note']],
                'verify' => ['verified_at' => now()->toDateTimeString()],
                'close' => ['state' => 'closed'],
                'reopen' => ['state' => 'in_progress', 'resolution' => null, 'verified_at' => null],
                'comment' => [],
                default => $data,
            };
            $incident->record($request->user(), $action, $values, $data['note'] ?? null);

            return $incident;
        }, 3);
    }
}
