import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import {
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	products,
	productVariants
} from '../db/schema';
import type { MaintenanceRecord, MaintenanceStatus } from '#lib/maintenance/types';

export type MaintenanceInput = {
	id: string;
	issue: string;
	location: string;
	assignee: string;
	estimatedCost: number;
	actualCost: number;
	actions: string;
	notes: string;
};
export class MaintenanceError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}
function normalize(input: MaintenanceInput) {
	if (!input.issue.trim()) throw new MaintenanceError('Masalah wajib diisi');
	if (
		!Number.isInteger(input.estimatedCost) ||
		input.estimatedCost < 0 ||
		!Number.isInteger(input.actualCost) ||
		input.actualCost < 0
	)
		throw new MaintenanceError('Biaya tidak boleh negatif');
	return {
		issue: input.issue.trim(),
		location: input.location.trim(),
		assignee: input.assignee.trim(),
		estimatedCost: input.estimatedCost,
		actualCost: input.actualCost,
		actions: input.actions.trim(),
		notes: input.notes.trim()
	};
}
function view(
	row: typeof maintenanceRecords.$inferSelect & {
		unitCode: string | null;
		productId: string;
		productName: string;
		variantName: string;
	}
): MaintenanceRecord {
	return {
		id: row.id,
		unitCode: row.unitCode ?? `${row.quantity} unit`,
		productId: row.productId,
		productName: row.productName,
		variantName: row.variantName,
		status: row.status as MaintenanceStatus,
		damageLevel: row.damageLevel as MaintenanceRecord['damageLevel'],
		issue: row.issue,
		source: row.source,
		location: row.location,
		assignee: row.assignee,
		estimatedCost: row.estimatedCost,
		actualCost: row.actualCost,
		reportedAt: row.reportedAt.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
		startedAt: row.startedAt?.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
		completedAt: row.completedAt?.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
		actions: row.actions,
		notes: row.notes
	};
}
const query = () =>
	db
		.select({
			record: maintenanceRecords,
			unitCode: inventoryUnits.code,
			productId: products.id,
			productName: products.name,
			variantName: productVariants.name
		})
		.from(maintenanceRecords)
		.innerJoin(productVariants, eq(productVariants.id, maintenanceRecords.variantId))
		.innerJoin(products, eq(products.id, productVariants.productId))
		.leftJoin(inventoryUnits, eq(inventoryUnits.id, maintenanceRecords.unitId));
export async function listMaintenance() {
	return (await query().orderBy(asc(maintenanceRecords.reportedAt))).map(({ record, ...joined }) =>
		view({ ...record, ...joined })
	);
}
export async function getMaintenance(id: string) {
	const [row] = await query().where(eq(maintenanceRecords.id, id));
	return row ? view({ ...row.record, ...row }) : undefined;
}
export async function updateMaintenance(input: MaintenanceInput, _actorId: string | null) {
	const [row] = await db
		.update(maintenanceRecords)
		.set(normalize(input))
		.where(and(eq(maintenanceRecords.id, input.id), isNull(maintenanceRecords.completedAt)))
		.returning();
	if (!row) throw new MaintenanceError('Perawatan tidak ditemukan atau sudah selesai', 404);
	return row;
}
const transitions: Record<string, MaintenanceStatus[]> = {
	'Menunggu pemeriksaan': ['Menunggu perbaikan', 'Sedang dikerjakan', 'Tidak dapat diperbaiki'],
	'Menunggu perbaikan': ['Sedang dikerjakan', 'Tidak dapat diperbaiki'],
	'Sedang dikerjakan': ['Selesai', 'Tidak dapat diperbaiki']
};
export async function transitionMaintenance(
	id: string,
	target: MaintenanceStatus,
	actorId: string | null
) {
	return db.transaction(async (tx) => {
		const [record] = await tx
			.select()
			.from(maintenanceRecords)
			.where(eq(maintenanceRecords.id, id))
			.for('update');
		if (!record) throw new MaintenanceError('Perawatan tidak ditemukan', 404);
		if (!transitions[record.status]?.includes(target))
			throw new MaintenanceError('Perubahan status tidak valid', 409);
		if (target === 'Selesai' || target === 'Tidak dapat diperbaiki') {
			if (
				!record.actions.trim() ||
				!record.location.trim() ||
				!record.assignee.trim() ||
				record.assignee === 'Belum ditentukan'
			)
				throw new MaintenanceError('Tindakan, lokasi, dan penanggung jawab wajib diisi');
			await tx
				.select()
				.from(productVariants)
				.where(eq(productVariants.id, record.variantId))
				.for('update');
			if (record.unitId) {
				await tx
					.select()
					.from(inventoryUnits)
					.where(eq(inventoryUnits.id, record.unitId))
					.for('update');
				await tx
					.update(inventoryUnits)
					.set(target === 'Selesai' ? { condition: 'Baik' } : { condition: 'Rusak' })
					.where(eq(inventoryUnits.id, record.unitId));
			} else if (target === 'Selesai')
				await tx.insert(inventoryMovements).values({
					variantId: record.variantId,
					quantity: record.quantity,
					type: 'maintenance-return',
					reason: `Perawatan ${record.id} selesai`,
					actorId
				});
		}
		const now = new Date();
		const [updated] = await tx
			.update(maintenanceRecords)
			.set({
				status: target,
				startedAt: target === 'Sedang dikerjakan' ? (record.startedAt ?? now) : record.startedAt,
				completedAt: ['Selesai', 'Tidak dapat diperbaiki'].includes(target) ? now : null,
				createdBy: actorId
			})
			.where(eq(maintenanceRecords.id, id))
			.returning();
		return updated;
	});
}
