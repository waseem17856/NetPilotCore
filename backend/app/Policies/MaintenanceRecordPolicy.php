<?php

namespace App\Policies;

use App\Models\MaintenanceRecord;
use App\Models\User;
use App\Role;

class MaintenanceRecordPolicy
{
    public function create(User $user): bool
    {
        return $user->is_active && in_array($user->role, [Role::Administrator, Role::NetworkAdministrator], true);
    }

    public function permits(User $user, MaintenanceRecord $record, string $action): bool
    {
        if (! $user->is_active) {
            return false;
        }

        return match ($action) {
            'verify','return' => $user->role === Role::Administrator && $user->id !== $record->submitted_by,
            'assign','edit','cancel' => $this->create($user),
            'comment','start','complete' => $this->create($user) || ($user->role === Role::Support && $record->assignee_id === $user->id),
            default => false,
        };
    }

    public function transitions(MaintenanceRecord $record, bool $archived): array
    {
        return match ($record->state) {
            'scheduled' => $archived ? ['cancel'] : ['edit', 'assign', 'comment', 'start', 'cancel'],
            'in_progress' => $archived ? ['cancel'] : ['assign', 'comment', 'complete', 'cancel'],
            'awaiting_verification' => $archived ? ['verify'] : ['verify', 'return'],
            default => [],
        };
    }
}
