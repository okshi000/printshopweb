<?php

namespace App\Http\Controllers\Reports;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

trait ReportHelperTrait
{
    /**
     * Build a DB-driver aware date format expression for grouping.
     */
    protected function dateFormatExpr(string $column, string $period): string
    {
        $driver = DB::getDriverName();

        if ($driver === 'sqlite') {
            if ($period === 'quarterly') {
                return "(strftime('%Y', $column) || '-Q' || ((CAST(strftime('%m', $column) AS INTEGER) + 2) / 3))";
            }

            $sqliteFormat = match ($period) {
                'daily' => '%Y-%m-%d',
                'weekly' => '%Y-%W',
                'monthly' => '%Y-%m',
                'yearly' => '%Y',
                default => '%Y-%m',
            };

            return "strftime('{$sqliteFormat}', $column)";
        }

        // MySQL / MariaDB
        if ($period === 'quarterly') {
            return "CONCAT(YEAR($column), '-Q', QUARTER($column))";
        }

        $mysqlFormat = match ($period) {
            'daily' => '%Y-%m-%d',
            'weekly' => '%Y-%u',
            'monthly' => '%Y-%m',
            'yearly' => '%Y',
            default => '%Y-%m',
        };

        return "DATE_FORMAT($column, '{$mysqlFormat}')";
    }

    /**
     * Calculate the previous period's start and end dates matching the same duration.
     *
     * @return array{0: string, 1: string}
     */
    protected function previousPeriodDates(string $startDate, string $endDate): array
    {
        $start = Carbon::parse($startDate);
        $end = Carbon::parse($endDate);
        $periodDays = $start->diffInDays($end) + 1;

        $prevEnd = $start->copy()->subDay()->format('Y-m-d');
        $prevStart = $start->copy()->subDays($periodDays)->format('Y-m-d');

        return [$prevStart, $prevEnd];
    }

    /**
     * Stream a UTF-8 BOM CSV file compatible with Microsoft Excel.
     */
    protected function csvResponse(string $filename, array $headers, iterable $rows): StreamedResponse
    {
        $safeFilename = preg_replace('/[^a-zA-Z0-9_\-.]/', '_', $filename);

        return response()->streamDownload(function () use ($headers, $rows) {
            $handle = fopen('php://output', 'w');
            // UTF-8 BOM so Excel displays Arabic characters properly
            fwrite($handle, "\xEF\xBB\xBF");
            fputcsv($handle, $headers);

            foreach ($rows as $row) {
                fputcsv($handle, $row);
            }

            fclose($handle);
        }, "{$safeFilename}.csv", [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }
}
