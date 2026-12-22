<?php

namespace App\Http\Requests;

use App\Models\MaintenanceRecord;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\ValidationException;

class MaintenanceRequest extends FormRequest
{
    public function authorize(): bool
    {
        return ! $this->isMethod('post') || $this->user()->can('create', MaintenanceRecord::class);
    }

    public function validationData(): array
    {
        if (! $this->isJson() || $this->query->count() || array_diff_key($this->json()->all(), $this->rules())) {
            throw ValidationException::withMessages(['request' => 'Send only the expected JSON fields.']);
        }

        return $this->json()->all();
    }

    public static function timeRule(): array
    {
        return ['bail', 'string', 'regex:/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/D', 'date_format:Y-m-d\TH:i:sP,Y-m-d\TH:i:s\Z'];
    }

    public function rules(): array
    {
        $id = 'integer:strict|min:1|max:9007199254740991';
        $clean = function ($attribute, $value, $fail) {
            // Permit ordinary review labels while retaining the block on headers and opaque values.
            $checked = preg_replace('/\bauthorization(?=[ \t]+(?:tests?|checks?|reviews?|testing|restrictions?|polic(?:y|ies)|rules?)[.!?]?\z)/i', '', $value);
            if (preg_match('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]|(?:passw(?:or)?d|secret|token|community|api[-_ ]?key|bearer|authorization|private[-_ ]?key|pwd|psk|passphrase|pre[-_ ]?shared[-_ ]?key)\b|:\/\/[^\/\s]+:[^\/\s]+@|gh[pousr]_[\w]{20,}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\./i', $checked) !== 0) {
                $fail('Use plain text without credentials or configuration data.');
            }
        };
        $text = ['bail', 'required', 'string', 'max:2000', $clean];
        $planning = ['title' => ['bail', 'required', 'string', 'max:150', $clean], 'description' => $text,
            'device_id' => 'required|'.$id, 'incident_id' => 'present|nullable|'.$id,
            'type' => 'required|string|in:preventive,corrective', 'priority' => 'required|string|in:low,medium,high,critical',
            'planned_start' => ['required', ...self::timeRule()], 'planned_end' => ['required', ...self::timeRule()]];
        if ($this->isMethod('post')) {
            return $planning + ['assignee_id' => 'nullable|'.$id];
        }

        return ['revision' => 'required|integer:strict|min:1', 'action' => 'required|string|in:edit,assign,start,comment,complete,verify,return,cancel'] +
        match ($this->input('action')) {
            'edit' => $planning,
            'assign' => ['assignee_id' => 'required|'.$id],
            'cancel' => ['confirmed' => 'required|accepted', 'note' => $text],
            'complete','return','comment' => ['note' => $text],
            default => [],
        };
    }
}
