<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('maintenance_records', function (Blueprint $t) {
            $t->id();
            $t->foreignId('device_id')->constrained()->restrictOnDelete();
            $t->foreignId('incident_id')->nullable()->index()->constrained()->restrictOnDelete();
            $t->foreignId('creator_id')->constrained('users')->restrictOnDelete();
            foreach (['assignee_id', 'submitted_by', 'verified_by'] as $field) {
                $t->foreignId($field)->nullable()->constrained('users')->restrictOnDelete();
            }
            $t->string('title', 150);
            $t->text('description');
            $t->string('type', 16);
            $t->string('priority', 12);
            $t->string('state', 24);
            $t->dateTime('planned_start');
            $t->dateTime('planned_end');
            foreach (['started_at', 'finished_at', 'verified_at'] as $field) {
                $t->dateTime($field)->nullable();
            }
            $t->text('result')->nullable();
            $t->unsignedInteger('revision');
            $t->timestamps();
            $t->index(['device_id', 'state', 'planned_start'], 'maintenance_device_window');
            $t->index(['assignee_id', 'state', 'planned_start'], 'maintenance_staff_window');
            $t->index(['state', 'planned_end']);
        });
        Schema::create('maintenance_events', function (Blueprint $t) {
            $t->id();
            $t->foreignId('maintenance_id')->constrained('maintenance_records')->restrictOnDelete();
            $t->foreignId('actor_id')->constrained('users')->restrictOnDelete();
            $t->string('action', 16);
            $t->string('previous_state', 24)->nullable();
            $t->string('state', 24);
            $t->unsignedInteger('revision');
            $t->json('changes');
            $t->text('note')->nullable();
            $t->dateTime('created_at');
            $t->unique(['maintenance_id', 'revision']);
        });
    }

    public function down(): void
    {
        throw new LogicException('Retain maintenance history. Roll back application code only.');
    }
};
