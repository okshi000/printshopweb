<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'login' => 'nullable|string|max:191',
            'email' => 'nullable|string|max:191',
            'username' => 'nullable|string|max:191',
            'password' => 'required|string|max:255',
        ]);

        $loginInput = trim((string) ($request->input('login') ?? $request->input('email') ?? $request->input('username') ?? ''));

        if ($loginInput === '') {
            throw ValidationException::withMessages([
                'login' => ['يرجى إدخال اسم المستخدم أو البريد الإلكتروني.'],
                'email' => ['يرجى إدخال اسم المستخدم أو البريد الإلكتروني.'],
            ]);
        }

        $user = User::where('email', $loginInput)
            ->orWhere('name', $loginInput)
            ->first();

        if (!$user || !Hash::check($request->password, $user->password)) {
            Log::warning('Failed login attempt', [
                'login' => $loginInput,
                'ip' => $request->ip(),
                'user_agent' => substr((string) $request->userAgent(), 0, 200),
            ]);

            throw ValidationException::withMessages([
                'login' => ['بيانات الدخول غير صحيحة.'],
                'email' => ['بيانات الدخول غير صحيحة.'],
            ]);
        }

        // Revoke previous tokens on fresh login
        $user->tokens()->delete();

        $token = $user->createToken('auth-token')->plainTextToken;

        ActivityLog::log('login', 'auth', "تسجيل دخول المستخدم: {$user->name}", null, null, null, $user->id);

        return response()->json([
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'full_name' => $user->full_name,
                'email' => $user->email,
                'role' => $user->role,
                'permissions' => $user->getAllPermissions()->pluck('name'),
            ],
            'token' => $token,
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user) {
            ActivityLog::log('logout', 'auth', "تسجيل خروج المستخدم: {$user->name}");
            $user->currentAccessToken()?->delete();
        }

        return response()->json(['message' => 'تم تسجيل الخروج بنجاح']);
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user();

        return response()->json([
            'id' => $user->id,
            'name' => $user->name,
            'full_name' => $user->full_name,
            'email' => $user->email,
            'role' => $user->role,
            'permissions' => $user->getAllPermissions()->pluck('name'),
        ]);
    }
}
