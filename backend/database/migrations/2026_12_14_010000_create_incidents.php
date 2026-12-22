<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('incidents', function (Blueprint $t) {
            $t->id();
            $t->string('reference', 32)->unique();
            $t->foreignId('alert_id')->nullable()->unique()->constrained();
            $t->foreignId('device_id')->nullable()->constrained();
            $t->foreignId('assignee_id')->nullable()->constrained('users');
            $t->string('title', 160);
            $t->text('description');
            $t->string('priority', 12)->index();
            $t->string('state', 16)->default('open')->index();
            $t->text('resolution')->nullable();
            $t->timestamp('verified_at')->nullable();
            $t->timestamps();
            $t->index(['assignee_id', 'state']);
        });
        Schema::create('incident_updates', function (Blueprint $t) {
            $t->id();
            $t->foreignId('incident_id')->constrained();
            $t->foreignId('actor_id')->constrained('users');
            $t->string('action', 20);
            $t->text('note')->nullable();
            $t->json('changes');
            $t->timestamp('created_at');
            $t->index(['incident_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('incident_updates');
        Schema::dropIfExists('incidents');
    }
};
