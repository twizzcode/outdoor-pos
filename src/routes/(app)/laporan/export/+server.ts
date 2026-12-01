import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { reportCsv } from '#lib/server/services/reports.ts';
import type { ReportPeriod } from '#lib/reports/types';

const periods = new Set<ReportPeriod>(['7 hari', '30 hari', '6 bulan']);

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user)
		redirect(303, `/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`);
	const period = url.searchParams.get('period') as ReportPeriod | null;
	if (!period || !periods.has(period)) error(400, 'Periode laporan tidak valid');
	return new Response(await reportCsv(period), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="laporan-${period.replaceAll(' ', '-')}.csv"`
		}
	});
};
