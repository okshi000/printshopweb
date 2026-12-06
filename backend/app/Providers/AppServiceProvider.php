<?php

namespace App\Providers;

use App\Models\InvoiceItem;
use App\Observers\InvoiceItemObserver;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        InvoiceItem::observe(InvoiceItemObserver::class);

        RateLimiter::for('login', function (Request $request) {
            $login = strtolower(trim((string) ($request->input('login') ?? $request->input('email') ?? $request->input('username') ?? '')));
            return [
                Limit::perMinute(6)
                    ->by($login . '|' . $request->ip())
                    ->response(function (Request $req, array $headers) {
                        $retryAfter = (int) ($headers['Retry-After'] ?? 60);
                        return response()->json([
                            'message' => "تم تجاوز الحد المسموح لمحاولات تسجيل الدخول. يرجى الانتظار {$retryAfter} ثانية ثم المحاولة مجدداً.",
                        ], 429, $headers);
                    }),
                Limit::perMinute(20)->by('ip:' . $request->ip()),
            ];
        });

        RateLimiter::for('api', function (Request $request) {
            $key = $request->user()?->id ? 'user:' . $request->user()->id : 'ip:' . $request->ip();
            return Limit::perMinute(240)->by($key);
        });
    }
}
