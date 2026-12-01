import { sql } from 'drizzle-orm';
import { db } from '../db';
import type { ReportData, ReportPeriod } from '#lib/reports/types';

const periods = new Set<ReportPeriod>(['7 hari', '30 hari', '6 bulan']);

export class ReportError extends Error {
	constructor(message: string) {
		super(message);
	}
}

function validatePeriod(period: ReportPeriod) {
	if (!periods.has(period)) throw new ReportError('Periode laporan tidak valid');
	return period;
}

function rangeSql(period: ReportPeriod) {
	const interval =
		period === '7 hari'
			? sql`interval '6 days'`
			: period === '30 hari'
				? sql`interval '29 days'`
				: sql`interval '5 months'`;
	const truncate = period === '6 bulan' ? sql.raw("'month'") : sql.raw("'day'");
	return sql`select
		(date_trunc(${truncate}, now() at time zone 'Asia/Jakarta') - ${interval}) at time zone 'Asia/Jakarta' as start_at,
		(date_trunc('day', now() at time zone 'Asia/Jakarta') + interval '1 day') at time zone 'Asia/Jakarta' as end_at`;
}

function completedTransactions(period: ReportPeriod) {
	return sql`
		with report_range as (${rangeSql(period)}),
		transaction_values as (
			select t.id, t.completed_at,
				greatest(0, coalesce(sum((i.package_price + i.extra_daily_price * greatest(0, (t.return_date - t.start_date + 1) - 3)) * i.quantity), 0)::int - t.discount) as rental_revenue,
				coalesce((select r.manual_fee + coalesce(sum(ri.damage_fee + ri.lost_fee), 0)::int from returns r left join return_inspections ri on ri.return_id = r.id where r.transaction_id = t.id and r.status = 'Selesai' group by r.id), 0) + coalesce(sum(i.extra_daily_price * i.quantity * greatest(0, ret.actual_return_date - t.return_date)), 0)::int as fee_revenue
			from rental_transactions t
			join report_range rr on t.completed_at >= rr.start_at and t.completed_at < rr.end_at
			left join rental_items i on i.transaction_id = t.id
			left join returns ret on ret.transaction_id = t.id and ret.status = 'Selesai'
			where t.status = 'Selesai'
			group by t.id
		)`;
}

export async function getReport(periodInput: ReportPeriod): Promise<ReportData> {
	const period = validatePeriod(periodInput);
	const bucket = period === '6 bulan' ? sql.raw("'month'") : sql.raw("'day'");
	const label =
		period === '6 bulan' ? sql`to_char(bucket, 'Mon YY')` : sql`to_char(bucket, 'DD Mon')`;
	const revenueRows = await db.execute<{
		label: string;
		revenue: number;
		transactions: number;
	}>(sql`${completedTransactions(period)}
		select ${label} as label, sum(rental_revenue + fee_revenue)::int as revenue, count(*)::int as transactions
		from (select *, date_trunc(${bucket}, completed_at at time zone 'Asia/Jakarta') as bucket from transaction_values) values
		group by bucket order by bucket`);

	const productRows = await db.execute<{
		name: string;
		category: string;
		rentals: number;
		revenue: number;
		utilization: number;
	}>(sql`
		with report_range as (${rangeSql(period)}),
		item_values as (
			select i.id, i.transaction_id, i.variant_id, i.quantity,
				i.extra_daily_price * i.quantity * greatest(0, ret.actual_return_date - t.return_date) as late_fee,
				((i.package_price + i.extra_daily_price * greatest(0, (t.return_date - t.start_date + 1) - 3)) * i.quantity)::numeric as gross,
				t.discount, sum((i.package_price + i.extra_daily_price * greatest(0, (t.return_date - t.start_date + 1) - 3)) * i.quantity) over (partition by t.id)::numeric as transaction_gross
			from rental_transactions t
			join report_range rr on t.completed_at >= rr.start_at and t.completed_at < rr.end_at
			join rental_items i on i.transaction_id = t.id
			left join returns ret on ret.transaction_id = t.id and ret.status = 'Selesai'
			where t.status = 'Selesai'
		), return_fees as (
			select r.transaction_id, ri.rental_item_id, sum(ri.damage_fee + ri.lost_fee)::int as item_fee
			from returns r join return_inspections ri on ri.return_id = r.id where r.status = 'Selesai'
			group by r.transaction_id, ri.rental_item_id
		), return_totals as (
			select transaction_id, manual_fee from returns where status = 'Selesai'
		), product_stock as (
			select p.id,
				coalesce((select sum(m.quantity) from product_variants pv join inventory_movements m on m.variant_id = pv.id where pv.product_id = p.id), 0) +
				coalesce((select count(*) from product_variants pv join inventory_units u on u.variant_id = pv.id where pv.product_id = p.id and u.archived_at is null), 0) as stock
			from products p
		)
		select p.name, c.name as category, count(distinct iv.transaction_id)::int as rentals,
			round(sum(
				case when iv.transaction_gross = 0 then 0 else iv.gross / iv.transaction_gross * greatest(0, iv.transaction_gross - iv.discount) end +
				coalesce(rf.item_fee, 0) + coalesce(iv.late_fee, 0) +
				case when iv.transaction_gross = 0 then 0 else iv.gross / iv.transaction_gross * coalesce(rt.manual_fee, 0) end
			))::int as revenue,
			least(100, round(sum(iv.quantity)::numeric / greatest(ps.stock, 1) * 100))::int as utilization
		from item_values iv
		join product_variants pv on pv.id = iv.variant_id
		join products p on p.id = pv.product_id
		join categories c on c.id = p.category_id
		join product_stock ps on ps.id = p.id
		left join return_fees rf on rf.transaction_id = iv.transaction_id and rf.rental_item_id = iv.id
		left join return_totals rt on rt.transaction_id = iv.transaction_id
		group by p.id, p.name, c.name, ps.stock
		order by revenue desc, p.name limit 10`);

	const statusRows = await db.execute<{ status: string; count: number }>(sql`
		with report_range as (${rangeSql(period)})
		select case when t.status = 'Sedang disewa' and t.return_date < (now() at time zone 'Asia/Jakarta')::date then 'Terlambat' else t.status end as status,
			count(*)::int as count
		from rental_transactions t, report_range rr
		where coalesce(t.completed_at, t.created_at) >= rr.start_at and coalesce(t.completed_at, t.created_at) < rr.end_at and t.status <> 'Dibatalkan'
		group by 1 order by 1`);

	const maintenanceRows = await db.execute<{ label: string; cost: number }>(sql`
		with report_range as (${rangeSql(period)})
		select c.name as label, sum(case when m.actual_cost > 0 then m.actual_cost else m.estimated_cost end)::int as cost
		from maintenance_records m
		join report_range rr on coalesce(m.completed_at, m.reported_at) >= rr.start_at and coalesce(m.completed_at, m.reported_at) < rr.end_at
		join product_variants pv on pv.id = m.variant_id
		join products p on p.id = pv.product_id
		join categories c on c.id = p.category_id
		group by c.name order by cost desc`);

	return {
		revenue: revenueRows.map((row) => ({
			...row,
			revenue: Number(row.revenue),
			transactions: Number(row.transactions)
		})),
		products: productRows.map((row) => ({
			...row,
			rentals: Number(row.rentals),
			revenue: Number(row.revenue),
			utilization: Number(row.utilization)
		})),
		status: statusRows.map((row) => ({ ...row, count: Number(row.count) })),
		maintenance: maintenanceRows.map((row) => ({ ...row, cost: Number(row.cost) }))
	};
}

function csvCell(value: string | number) {
	const text = String(value);
	return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function reportCsv(period: ReportPeriod) {
	const report = await getReport(period);
	const rows: (string | number)[][] = [
		['Bagian', 'Nama', 'Kategori', 'Jumlah', 'Pendapatan/Biaya', 'Utilisasi'],
		...report.revenue.map((row) => [
			'Pendapatan',
			row.label,
			'',
			row.transactions,
			row.revenue,
			''
		]),
		...report.products.map((row) => [
			'Produk',
			row.name,
			row.category,
			row.rentals,
			row.revenue,
			`${row.utilization}%`
		]),
		...report.status.map((row) => ['Status', row.status, '', row.count, '', '']),
		...report.maintenance.map((row) => ['Perawatan', row.label, '', '', row.cost, ''])
	];
	return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export async function getDashboard() {
	const [summary] = await db.execute<{
		products: number;
		total: number;
		available: number;
		rented: number;
		reserved: number;
		maintenance: number;
	}>(sql`
		with quantity_stock as (select variant_id, sum(quantity)::int as stock from inventory_movements group by variant_id),
		unit_stock as (select variant_id, count(*)::int as stock, count(*) filter (where condition = 'Baik')::int as good from inventory_units where archived_at is null group by variant_id),
		rented as (select i.variant_id, sum(i.quantity)::int as amount from rental_items i join rental_transactions t on t.id = i.transaction_id where t.status = 'Sedang disewa' group by i.variant_id),
		reserved as (select variant_id, sum(amount)::int as amount from (
			select i.variant_id, i.quantity as amount from rental_items i join rental_transactions t on t.id = i.transaction_id where t.status in ('Reservasi', 'Siap diambil')
			union all select i.variant_id, i.quantity from reservation_items i join reservations r on r.id = i.reservation_id where r.status in ('Draft', 'Dikonfirmasi', 'Siap diambil')
		) values group by variant_id),
		maintenance as (select variant_id, sum(quantity)::int as amount from maintenance_records where status not in ('Selesai', 'Tidak dapat diperbaiki') group by variant_id),
		variants as (select pv.id, p.tracking_mode, coalesce(q.stock, u.stock, 0) as stock, coalesce(u.good, q.stock, 0) as usable, coalesce(rt.amount, 0) as rented, coalesce(rs.amount, 0) as reserved, coalesce(m.amount, 0) as maintenance from product_variants pv join products p on p.id = pv.product_id left join quantity_stock q on q.variant_id = pv.id left join unit_stock u on u.variant_id = pv.id left join rented rt on rt.variant_id = pv.id left join reserved rs on rs.variant_id = pv.id left join maintenance m on m.variant_id = pv.id where p.archived_at is null and pv.archived_at is null)
		select (select count(*) from products where archived_at is null)::int as products,
			coalesce(sum(stock), 0)::int as total, coalesce(sum(greatest(0, usable - rented - reserved)), 0)::int as available,
			coalesce(sum(rented), 0)::int as rented, coalesce(sum(reserved), 0)::int as reserved, coalesce(sum(maintenance), 0)::int as maintenance from variants`);
	const attention = await db.execute<{
		id: string;
		name: string;
		available: number;
		stock: number;
		threshold: number;
	}>(sql`
		with stock as (select pv.product_id, coalesce(sum(m.quantity), 0)::int as amount from product_variants pv left join inventory_movements m on m.variant_id = pv.id group by pv.product_id),
		units as (select pv.product_id, count(*) filter (where u.archived_at is null and u.condition = 'Baik')::int as amount from product_variants pv left join inventory_units u on u.variant_id = pv.id group by pv.product_id)
		select p.id, p.name, case when p.tracking_mode = 'unit' then coalesce(u.amount, 0) else coalesce(s.amount, 0) end as available,
			case when p.tracking_mode = 'unit' then coalesce(u.amount, 0) else coalesce(s.amount, 0) end as stock,
			max(pv.low_stock_threshold)::int as threshold
		from products p join product_variants pv on pv.product_id = p.id left join stock s on s.product_id = p.id left join units u on u.product_id = p.id
		where p.archived_at is null and pv.archived_at is null group by p.id, p.name, p.tracking_mode, s.amount, u.amount
		having case when p.tracking_mode = 'unit' then coalesce(u.amount, 0) else coalesce(s.amount, 0) end <= max(pv.low_stock_threshold)
		order by available, p.name limit 3`);
	const activities = await db.execute<{
		id: string;
		title: string;
		detail: string;
		occurred_at: Date;
	}>(sql`
		(select 'stock:' || id as id, 'Pergerakan stok' as title, reason as detail, created_at as occurred_at from inventory_movements order by created_at desc limit 3)
		union all
		(select 'maintenance:' || id as id, 'Perawatan ' || status as title, issue as detail, updated_at as occurred_at from maintenance_records order by updated_at desc limit 3)
		order by occurred_at desc limit 4`);
	return {
		summary: {
			products: Number(summary.products),
			total: Number(summary.total),
			available: Number(summary.available),
			rented: Number(summary.rented),
			reserved: Number(summary.reserved),
			maintenance: Number(summary.maintenance)
		},
		attention: attention.map((row) => ({
			...row,
			available: Number(row.available),
			stock: Number(row.stock),
			status: Number(row.available) === 0 ? 'Habis' : 'Stok rendah'
		})),
		activities: activities.map((row) => ({
			id: row.id,
			title: row.title,
			detail: row.detail,
			time: new Date(row.occurred_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
		}))
	};
}
