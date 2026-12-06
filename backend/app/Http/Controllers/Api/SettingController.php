<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use Illuminate\Http\Request;

class SettingController extends Controller
{
    private const ALLOWED_KEYS = [
        'company_name',
        'company_phone',
        'company_address',
        'company_email',
        'primary_color',
        'tax_number',
        'invoice_notes',
        'currency',
    ];

    public function index()
    {
        $settings = Setting::all()->pluck('value', 'key');
        return response()->json([
            'status' => 'success',
            'data' => $settings,
        ]);
    }

    public function update(Request $request)
    {
        $request->validate([
            'company_name' => 'nullable|string|max:191',
            'company_phone' => 'nullable|string|max:50',
            'company_address' => 'nullable|string|max:500',
            'company_email' => 'nullable|email|max:191',
            'primary_color' => ['nullable', 'string', 'max:20', 'regex:/^#?[0-9a-fA-F]{3,8}$/'],
            'tax_number' => 'nullable|string|max:100',
            'invoice_notes' => 'nullable|string|max:2000',
            'currency' => 'nullable|string|max:20',
            'company_stamp' => 'nullable|image|mimes:jpeg,png,jpg,webp|max:2048',
            'company_logo' => 'nullable|image|mimes:jpeg,png,jpg,webp|max:2048',
        ]);

        foreach (self::ALLOWED_KEYS as $key) {
            if ($request->has($key)) {
                Setting::updateOrCreate(
                    ['key' => $key],
                    ['value' => (string) $request->input($key, '')]
                );
            }
        }

        if ($request->hasFile('company_stamp')) {
            $path = $request->file('company_stamp')->store('settings', 'public');
            Setting::updateOrCreate(['key' => 'company_stamp'], ['value' => '/storage/' . $path]);
        }

        if ($request->hasFile('company_logo')) {
            $path = $request->file('company_logo')->store('settings', 'public');
            Setting::updateOrCreate(['key' => 'company_logo'], ['value' => '/storage/' . $path]);
        }

        return response()->json([
            'status' => 'success',
            'message' => 'تم حفظ الإعدادات بنجاح',
            'data' => Setting::all()->pluck('value', 'key'),
        ]);
    }
}
