<?php

namespace App\Http\Controllers;

use App\Models\Device;
use App\Reports\OperationsReport;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

class ReportController
{
    public function __invoke(Request $request, OperationsReport $report)
    {
        Gate::authorize('viewAny', Device::class);
        $rules = [
            'from' => 'bail|required_with:to|date_format:Y-m-d',
            'to' => 'bail|required_with:from|date_format:Y-m-d',
            'device_id' => 'integer|between:1,9007199254740991',
        ];
        abort_if(array_diff_key($request->all(), $rules), 422, 'Unexpected filters.');
        $data = $request->validate($rules);
        $last = isset($data['to']) ? CarbonImmutable::parse($data['to'], 'UTC') : CarbonImmutable::today('UTC');
        $first = isset($data['from']) ? CarbonImmutable::parse($data['from'], 'UTC') : $last->subDays(DB::table('system_settings')->where('id', 1)->value('report_days') - 1);
        if ($first->year < 1000 || $last->year >= 9999 || $last < $first || $last >= $first->addDays(92)) {
            throw ValidationException::withMessages(['to' => 'Choose 1–92 consecutive UTC dates.']);
        }
        $device = isset($data['device_id']) ? Device::findOrFail($data['device_id']) : null;
        if ($device) {
            Gate::authorize('view', $device);
        }

        return response()->json($report->build($request->user(), $first, $last, $device))
            ->header('Cache-Control', 'private, no-store');
    }
}
