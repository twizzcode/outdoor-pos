import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import {
	inventoryMovements,
	inventoryUnits,
	maintenanceRecords,
	products,
	productVariants
} from '../db/schema';
import type { DamageLevel, MaintenanceRecord, MaintenanceStatus } from '#lib/maintenance/types';
import { integer, uuid } from './inventory';

export type MaintenanceInput = {
	id: string;
	issue: string;
	location: string;
	assignee: string;
	estimatedCost: number;
	actualCost: number;
	actions: string;
	notes: string;
	damageLevel?: DamageLevel;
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
	if (!integer(input.estimatedCost) || !integer(input.actualCost))
		throw new MaintenanceError('Biaya harus bilangan bulat tidak negatif');
	if (input.damageLevel !== undefined && !['Ringan', 'Sedang', 'Berat'].includes(input.damageLevel))
		throw new MaintenanceError('Tingkat kerusakan tidak valid');
	return {
		issue: input.issue.trim(),
		location: input.location.trim(),
		assignee: input.assignee.trim(),
		estimatedCost: input.estimatedCost,
		actualCost: input.actualCost,
		actions: input.actions.trim(),
		notes: input.notes.trim(),
		damageLevel: input.damageLevel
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
	if (!uuid(id)) return undefined;
	const [row] = await query().where(eq(maintenanceRecords.id, id));
	return row ? view({ ...row.record, ...row }) : undefined;
}
export async function updateMaintenance(input: MaintenanceInput, _actorId: string | null) {
	if (!uuid(input.id)) throw new MaintenanceError('Perawatan tidak ditemukan', 404);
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
	actorId: string | null,
	draft?: MaintenanceInput
) {
	if (!uuid(id)) throw new MaintenanceError('Perawatan tidak ditemukan', 404);
	const changes = draft ? normalize(draft) : undefined;
	return db.transaction(async (tx) => {
		const [stored] = await tx
			.select()
			.from(maintenanceRecords)
			.where(eq(maintenanceRecords.id, id))
			.for('update');
		if (!stored) throw new MaintenanceError('Perawatan tidak ditemukan', 404);
		const record = { ...stored, ...changes };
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
				const [unit] = await tx
					.select()
					.from(inventoryUnits)
					.where(eq(inventoryUnits.id, record.unitId))
					.for('update');
				if (!unit || unit.archivedAt) throw new MaintenanceError('Unit sudah tidak aktif', 409);
				await tx
					.update(inventoryUnits)
					.set(
						target === 'Selesai'
							? { condition: 'Baik', location: record.location }
							: { condition: 'Rusak' }
					)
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
				...changes,
				status: target,
				startedAt: target === 'Sedang dikerjakan' ? (record.startedAt ?? now) : record.startedAt,
				completedAt: ['Selesai', 'Tidak dapat diperbaiki'].includes(target) ? now : null
			})
			.where(eq(maintenanceRecords.id, id))
			.returning();
		return updated;
	});
}
