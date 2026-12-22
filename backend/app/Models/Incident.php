<?php

namespace App\Models;

use App\Role;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

class Incident extends Model
{
    protected $guarded = ['id'];

    public static function visible(User $user): Builder
    {
        abort_unless($user->is_active && in_array($user->role, Role::cases(), true), 403);

        return self::query()->when($user->role === Role::Support,
            fn ($q) => $q->where('assignee_id', $user->id));
    }

    public function record(User $actor, string $action, array $values, ?string $note = null): void
    {
        $diff = [];
        foreach ($values as $field => $value) {
            if ($value !== $this->$field) {
                $diff[$field] = [$this->$field, $value];
            }
        }
        abort_if(! $diff && $note === null, 409, 'Nothing changed.');
        $this->fill($values);
        $this->updated_at = now();
        $this->save();
        DB::table('incident_updates')->insert([
            'actor_id' => $actor->id, 'incident_id' => $this->id, 'action' => $action,
            'note' => $note, 'changes' => json_encode($diff, JSON_THROW_ON_ERROR), 'created_at' => now(),
        ]);
    }
}
