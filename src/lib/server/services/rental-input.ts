export function isRentalId(value: unknown): value is string {
	return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
}

export function isRentalDate(value: unknown): value is string {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
		return false;
	const date = new Date(`${value}T00:00:00Z`);
	return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isRupiah(value: unknown): value is number {
	return (
		typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647
	);
}

export function isPaymentMethod(value: unknown): value is 'Tunai' | 'Transfer' | 'QRIS' {
	return value === 'Tunai' || value === 'Transfer' || value === 'QRIS';
}
