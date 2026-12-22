<?php

namespace App\Http\Controllers;

use App\Faults\Rules;
use App\Models\Device;
use App\Models\Incident;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

class FaultController
{
    public function __invoke(Request $request)
    {
        Gate::authorize('viewAny', Device::class);
        $rules = [
            'rule' => 'required|in:repeated,intermittent,neighbor',
            'source' => 'required|in:local,simulated',
            'device_id' => 'required|integer|min:1',
            'search' => 'required|string|max:100',
            'page' => 'required|integer|between:1,1000000',
        ];
        abort_if(array_diff_key($request->all(), $rules) !== [], 422);
        $filters = $request->validate(array_map(fn ($r) => 'sometimes|'.$r, $rules));
        $now = now('UTC')->toImmutable();
        $devices = $this->observations($filters, $now);
        $rule = $filters['rule'] ?? null;
        $links = ! $rule || $rule === 'neighbor' ? DB::table('device_connections')->orderBy('id')->get(['id', 'device_a', 'device_b']) : [];
        [$rows, $sufficient] = Rules::evaluate($devices, $links, $rule);
        $page = (int) ($filters['page'] ?? 1);
        $data = array_slice($rows, ($page - 1) * 10, 10);
        $ids = array_unique(array_merge(...array_column($data, 'ids')));
        // Incident visibility must never influence matches, counts or pagination.
        $context = $this->context($request->user(), array_intersect_key($devices, array_flip($ids)));
        foreach ($data as &$row) {
            $row['devices'] = array_map(fn ($id) => $context[$id], $row['ids']);
        }

        return response()->json([
            'evaluated_at' => $now->toDateTimeString(), 'sufficient' => $sufficient,
            'devices' => array_values(array_map(fn ($d) => ['id' => $d['id'], 'name' => $d['name']], $devices)),
            'data' => $data, 'page' => $page, 'total' => count($rows), 'last_page' => max(1, ceil(count($rows) / 10)),
        ])->header('Cache-Control', 'private, no-store');
    }

    private function observations(array $filters, CarbonInterface $now): array
    {
        $devices = [];
        Device::query()->with('monitoring')->chunkById(200, function ($batch) use (&$devices, $filters, $now) {
            $checks = DB::table('monitoring_checks as h')->join('monitoring_configs as c', function ($join) {
                $join->on('c.device_id', 'h.device_id')->on('c.source', 'h.source')->on('c.address', 'h.address');
            })->whereIn('h.device_id', $batch->modelKeys())->whereBetween('h.checked_at', [$now->subDay(), $now])
                ->orderByDesc('h.checked_at')->orderByDesc('h.id')->groupLimit(5, 'h.device_id')
                ->get(['h.device_id', 'h.checked_at', 'h.status', 'h.scenario', 'h.source', 'h.address'])->groupBy('device_id');
            foreach ($batch as $device) {
                $config = $device->monitoring;
                $source = $config?->source;
                $address = $config?->address;
                $id = $device->id;
                $eligible = $source === 'simulated' || ($source === 'local' && $address === $device->ip_address && $address !== '');
                $series = $eligible ? $checks->get($id, collect())->filter(fn ($h) => $h->source === $source && $h->address === $address) : [];
                $matches = (! isset($filters['device_id']) || $id === (int) $filters['device_id'])
                    && (! isset($filters['source']) || $source === $filters['source'])
                    && mb_stripos($device->name.' '.$device->ip_address, $filters['search'] ?? '') !== false;
                $devices[$id] = compact('id', 'source', 'address', 'matches') + ['name' => $device->name, 'interval' => $config?->interval_minutes]
                    + Rules::series($series, (int) $config?->interval_minutes, $now->timestamp);
            }
        });

        return $devices;
    }

    private function context(User $user, array $devices): array
    {
        $ids = array_keys($devices);
        $alerts = DB::table('alerts')->whereIn('device_id', $ids)->where('open', true)->get(['id', 'device_id', 'source', 'address', 'state', 'severity']);
        foreach ($devices as $id => &$device) {
            unset($device['matches'], $device['repeated'], $device['intermittent']);
            $device['alert'] = $alerts->first(fn ($a) => $a->device_id === $id && $a->source === $device['source'] && $a->address === $device['address']);
            $device['linked'] = $device['manual'] = [];
        }
        unset($device);
        $visible = Incident::visible($user)->whereIn('device_id', $ids);
        $fields = ['id', 'device_id', 'alert_id', 'reference', 'state'];
        $linked = (clone $visible)->whereIn('alert_id', collect($devices)->pluck('alert.id')->filter())->get($fields);
        $manual = $visible->whereNull('alert_id')->whereIn('state', ['open', 'in_progress'])
            ->orderByDesc('id')->groupLimit(11, 'device_id')->get($fields);
        foreach ($linked->concat($manual) as $item) {
            $device = &$devices[$item->device_id];
            if ($item->alert_id && $device['alert']?->id !== $item->alert_id) {
                continue;
            }
            $device[$item->alert_id ? 'linked' : 'manual'][] = $item->only('id', 'reference', 'state');
        }

        return $devices;
    }
}
