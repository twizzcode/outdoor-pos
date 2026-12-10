<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import ReservationForm from '#lib/components/reservation-form.svelte';
	import type { Reservation } from '#lib/reservations/types';
	import type { PageProps } from './$types';
	import { postRentalAction } from '../../../transaksi/rental-action';

	let { data }: PageProps = $props();
	function initialReservation() {
		return data.reservation;
	}
	const reservation = initialReservation();

	async function save(value: Reservation) {
		const body = new FormData();
		body.set(
			'reservation',
			JSON.stringify({
				...value,
				items: value.items.map(({ variantId, quantity }) => ({ variantId, quantity }))
			})
		);
		const result = await postRentalAction(location.pathname, body, 'Reservasi gagal diperbarui');
		if (result.type === 'failure') {
			toast.error(result.message);
			return false;
		}
		toast.success('Reservasi diperbarui', {
			description: 'Perubahan tersimpan.'
		});
		await goto(resolve('/(app)/reservasi/[id]', { id: value.id }));
		return true;
	}
</script>

<svelte:head><title>Edit Reservasi — OutdoorPOS</title></svelte:head>

{#if reservation}
	<div class="space-y-5">
		<div>
			<h1 class="text-2xl font-bold tracking-tight md:text-3xl">Edit {reservation.code}</h1>
			<p class="mt-1 text-sm text-muted-foreground">
				Perbarui jadwal, status, atau barang reservasi.
			</p>
		</div>
		<ReservationForm
			{reservation}
			customers={data.customers}
			inventoryProducts={data.products}
			reservations={data.reservations}
			transactions={data.transactions}
			cancelHref={resolve('/(app)/reservasi/[id]', { id: reservation.id })}
			onSave={save}
		/>
	</div>
{:else}
	<div class="rounded-xl border p-8 text-center">
		<h1 class="font-semibold">Reservasi tidak ditemukan</h1>
		<a class="mt-2 inline-block text-sm text-primary underline" href={resolve('/(app)/reservasi')}>
			Kembali ke daftar
		</a>
	</div>
{/if}
