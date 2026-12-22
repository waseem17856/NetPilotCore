<?php

namespace App\Faults;

final class Rules
{
    // Checks arrive newest first, already scoped to the configured series.
    public static function series(iterable $checks, int $interval, int $now): array
    {
        $samples = [];
        $changes = 0;
        $previous = $now;
        foreach ($checks as $check) {
            $time = strtotime($check->checked_at.' UTC');
            if ($time > $now) {
                continue;
            }
            if ($previous - $time >= 120 * $interval || $now - $time > 86400 ||
                ! in_array($check->status, ['online', 'offline'], true)) {
                break;
            }
            if ($samples && end($samples)['status'] !== $check->status) {
                $changes++;
            }
            $samples[] = ['checked_at' => $check->checked_at, 'status' => $check->status, 'scenario' => $check->scenario ?? null];
            $previous = $time;
            if (count($samples) === 5) {
                break;
            }
        }

        return [
            'samples' => $samples, 'transitions' => $changes,
            'repeated' => ($samples[1]['status'] ?? null) === 'offline' && $samples[0]['status'] === 'offline',
            'intermittent' => count($samples) === 5 && $changes >= 3,
        ];
    }

    public static function evaluate(array $devices, iterable $links, ?string $rule): array
    {
        $rows = [];
        $sufficient = false;
        foreach ($devices as $id => $device) {
            foreach (['repeated' => 2, 'intermittent' => 5] as $name => $minimum) {
                if (($rule && $rule !== $name) || ! $device['matches']) {
                    continue;
                }
                $sufficient = $sufficient || count($device['samples']) >= $minimum;
                if ($device[$name]) {
                    $rows[] = ['rule' => $name, 'ids' => [$id], 'latest' => $device['samples'][0]['checked_at']];
                }
            }
        }
        $seen = [];
        foreach ($links as $link) {
            $ids = [$link->device_a, $link->device_b];
            sort($ids);
            [$a, $b] = $ids;
            $left = $devices[$a] ?? null;
            $right = $devices[$b] ?? null;
            if ($a === $b || isset($seen[$a][$b]) || ! $left || ! $right ||
                (! $left['matches'] && ! $right['matches']) || $left['source'] !== $right['source'] ||
                min(count($left['samples']), count($right['samples'])) < 2) {
                continue;
            }
            $seen[$a][$b] = true;
            $sufficient = true;
            $x = $left['samples'][0]['checked_at'];
            $y = $right['samples'][0]['checked_at'];
            $seconds = abs(strtotime($x.' UTC') - strtotime($y.' UTC'));
            if ($left['repeated'] && $right['repeated'] && $seconds <= 300) {
                $rows[] = ['rule' => 'neighbor', 'ids' => $ids, 'latest' => max($x, $y),
                    'connection' => $link->id, 'seconds' => $seconds];
            }
        }
        usort($rows, fn ($a, $b) => ($b['latest'] <=> $a['latest']) ?: ([$a['rule'], $a['ids']] <=> [$b['rule'], $b['ids']]));

        return [$rows, $sufficient];
    }
}
