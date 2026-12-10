<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { CalendarPlus } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import ReservationForm from '#lib/components/reservation-form.svelte';
	import type { Reservation } from '#lib/reservations/types';
	import type { PageProps } from './$types';
	import { postRentalAction } from '../../transaksi/rental-action';

	let { data }: PageProps = $props();

	async function save(reservation: Reservation) {
		const body = new FormData();
		body.set(
			'reservation',
			JSON.stringify({
				...reservation,
				items: reservation.items.map(({ variantId, quantity }) => ({ variantId, quantity }))
			})
		);
		const result = await postRentalAction(location.pathname, body, 'Reservasi gagal dibuat');
		if (result.type === 'failure') {
			toast.error(result.message);
			return false;
		}
		toast.success('Reservasi berhasil dibuat', {
			description: reservation.customerName
		});
		await goto(resolve('/(app)/reservasi'));
		return true;
	}
</script>

<svelte:head><title>Reservasi Baru — OutdoorPOS</title></svelte:head>

<div class="space-y-5">
	<section class="flex items-start gap-3">
		<span
			class="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground"
		>
			<CalendarPlus class="size-5" />
		</span>
		<div>
			<h1 class="text-2xl font-bold tracking-tight md:text-3xl">Reservasi baru</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				Pilih pelanggan, jadwal, dan barang yang dipesan.
			</p>
		</div>
	</section>
	<ReservationForm
		customers={data.customers}
		inventoryProducts={data.products}
		reservations={data.reservations}
		transactions={data.transactions}
		cancelHref={resolve('/(app)/reservasi')}
		onSave={save}
	/>
</div>
