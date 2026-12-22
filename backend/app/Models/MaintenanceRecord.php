<?php

namespace App\Models;

use App\Role;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class MaintenanceRecord extends Model
{
    public const ACTIVE = ['scheduled', 'in_progress'];

    public const PLANNING = ['title', 'description', 'priority', 'type', 'planned_start', 'planned_end', 'device_id', 'incident_id'];

    protected $fillable = self::PLANNING;

    public static function visible(User $user): Builder
    {
        abort_unless($user->is_active && in_array($user->role, Role::cases(), true), 403);

        return self::query()->when($user->role === Role::Support, fn ($q) => $q->where('maintenance_records.assignee_id', $user->id));
    }

    public function scopeBucket(Builder $q, string $bucket): void
    {
        match ($bucket) {
            'overdue' => $q->whereIn('state', self::ACTIVE)->where('planned_end', '<', now()),
            'upcoming' => $q->where('state', 'scheduled')->whereBetween('planned_start', [now(), now()->addDays(7)]),
            default => $q->where('state', $bucket)
        };
    }

    public function device()
    {
        return $this->belongsTo(Device::class)->withTrashed();
    }

    public function assignee()
    {
        return $this->belongsTo(User::class);
    }
}
