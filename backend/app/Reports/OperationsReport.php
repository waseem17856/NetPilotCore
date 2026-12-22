<?php

namespace App\Reports;

use App\Models\Alert;
use App\Models\Device;
use App\Models\Incident;
use App\Models\MaintenanceRecord;
use App\Models\MonitoringCheck;
use App\Models\User;
use App\Role;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

final class OperationsReport
{
    public function build(User $user, CarbonImmutable $first, CarbonImmutable $last, ?Device $device): array
    {
        $until = $last->addDay();
        $within = function (Builder $query, string $date, bool $unlinked = false) use ($first, $until, $device) {
            $query->where($date, '>=', $first)->where($date, '<', $until);
            if ($device) {
                return $query->where('device_id', $device->id);
            }

            return $query->where(function ($q) use ($unlinked) {
                $q->whereIn('device_id', Device::select('id'));
                if ($unlinked) {
                    $q->orWhereNull('device_id');
                }
            });
        };

        $checks = $within(MonitoringCheck::query(), 'checked_at')
            ->whereIn('source', ['local', 'simulated'])->whereIn('status', ['online', 'offline'])
            ->selectRaw("DATE(checked_at) as day, source,
                SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END) as successful,
                SUM(CASE WHEN status = 'offline' THEN 1 ELSE 0 END) as failed,
                AVG(CASE WHEN status = 'online' THEN latency_ms END) as latency")
            ->groupByRaw('DATE(checked_at), source')->orderBy('day')->orderBy('source')->get();

        $alerts = $within(Alert::query(), 'created_at')->whereIn('source', ['local', 'simulated'])
            ->selectRaw('source, state, COUNT(*) as total')->groupBy('source', 'state')->get();
        $incidents = $within(Incident::visible($user), 'created_at', true);
        $maintenance = $within(MaintenanceRecord::visible($user), 'planned_start');

        return [
            'from' => $first->toDateString(), 'to' => $last->toDateString(),
            'generated_at' => now('UTC')->toIso8601String(),
            'device_id' => $device?->id,
            'assigned_only' => $user->role === Role::Support,
            'devices' => Device::orderBy('name')->orderBy('id')->get(['id', 'name']),
            'checks' => $checks->map(function ($row) {
                $success = (int) $row->successful;
                $failed = (int) $row->failed;

                return [
                    'day' => $row->day, 'source' => $row->source, 'successful' => $success, 'failed' => $failed,
                    'percent' => round(100 * $success / ($success + $failed), 2),
                    'latency_ms' => $row->latency === null ? null : round((float) $row->latency, 2),
                ];
            }),
            'alerts' => [
                'local' => $alerts->where('source', 'local')->pluck('total', 'state'),
                'simulated' => $alerts->where('source', 'simulated')->pluck('total', 'state'),
            ],
            'incidents' => $this->states($incidents),
            'maintenance' => $this->states($maintenance),
        ];
    }

    private function states(Builder $query)
    {
        return $query->selectRaw('state, COUNT(*) as total')->groupBy('state')->pluck('total', 'state');
    }
}
