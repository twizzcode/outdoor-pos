import type { PageServerLoad } from './$types';
import { getReport } from '#lib/server/services/reports.ts';
import type { ReportPeriod } from '#lib/reports/types';

const periods = new Set<ReportPeriod>(['7 hari', '30 hari', '6 bulan']);

export const load: PageServerLoad = async ({ url }) => {
	const requested = url.searchParams.get('period') as ReportPeriod | null;
	const period = requested && periods.has(requested) ? requested : '30 hari';
	return { period, report: await getReport(period) };
};
