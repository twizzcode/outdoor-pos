<script lang="ts">
	import { postRentalAction } from '../../transaksi/rental-action';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		CalendarDays,
		Check,
		Clock3,
		Edit,
		FileText,
		PackageCheck,
		Phone,
		ShoppingBasket,
		UserRound,
		X
	} from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button';
	import * as Card from '#lib/components/ui/card';
	import * as Dialog from '#lib/components/ui/dialog';
	import * as Table from '#lib/components/ui/table';
	import ReservationStatusBadge from '#lib/components/reservation-status-badge.svelte';
	import { rupiah } from '#lib/inventory/format';
	import { rentalSubtotal } from '#lib/transactions/calculation';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const reservation = $derived(data.reservation);
	let cancelOpen = $state(false);
	let convertOpen = $state(false);
	const subtotal = $derived(
		reservation
			? rentalSubtotal(reservation.items, reservation.startDate, reservation.returnDate)
			: 0
	);

	let pending = $state(false);

	async function changeStatus(status: string) {
		if (pending) return false;
		const body = new FormData();
		body.set('status', status);
		pending = true;
		try {
			const result = await postRentalAction('?/status', body, 'Status reservasi gagal diperbarui');
			if (result.type === 'failure') {
				toast.error(result.message);
				return false;
			}
			await invalidateAll();
			return true;
		} finally {
			pending = false;
		}
	}

	async function confirmReservation() {
		if (!(await changeStatus('Dikonfirmasi'))) return;
		toast.success('Reservasi dikonfirmasi');
	}

	async function prepareItems() {
		if (!(await changeStatus('Siap diambil'))) return;
		toast.success('Barang ditandai siap diambil');
	}

	async function cancelReservation() {
		if (!(await changeStatus('Dibatalkan'))) return;
		cancelOpen = false;
		toast.success('Reservasi dibatalkan');
	}

	async function convertReservation() {
		if (pending) return;
		pending = true;
		try {
			const result = await postRentalAction<{ id: string }>(
				'?/convert',
				new FormData(),
				'Reservasi gagal dikonversi'
			);
			if (result.type === 'failure') return toast.error(result.message);
			if (result.type !== 'success' || !result.data?.id) return;
			convertOpen = false;
			toast.success('Reservasi dikonversi menjadi transaksi');
			await goto(resolve('/(app)/transaksi/[id]', { id: result.data.id }));
		} finally {
			pending = false;
		}
	}

	function formatDate(value: string) {
		return new Intl.DateTimeFormat('id-ID', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric'
		}).format(new Date(`${value}T12:00:00`));
	}
</script>

<svelte:head>
	<title>{reservation ? reservation.code : 'Reservasi tidak ditemukan'} — OutdoorPOS</title>
</svelte:head>

{#if reservation}
	<div class="space-y-6">
		<section class="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
			<div class="flex items-start gap-3">
				<Button href={resolve('/(app)/reservasi')} variant="ghost" size="icon" aria-label="Kembali">
					<ArrowLeft />
				</Button>
				<div>
					<div class="mb-2 flex flex-wrap items-center gap-2">
						<h1 class="text-2xl font-bold tracking-tight md:text-3xl">{reservation.code}</h1>
						<ReservationStatusBadge status={reservation.status} />
					</div>
					<p class="text-sm text-muted-foreground">Dibuat {reservation.createdAt}</p>
				</div>
			</div>
			<div class="flex flex-wrap gap-2">
				{#if !['Dikonversi', 'Dibatalkan'].includes(reservation.status)}<Button
						href={resolve('/(app)/reservasi/[id]/edit', { id: reservation.id })}
						variant="outline"
					>
						<Edit />Edit
					</Button>{/if}
				{#if reservation.status === 'Draft'}<Button disabled={pending} onclick={confirmReservation}>
						<Check />Konfirmasi
					</Button>{:else if reservation.status === 'Dikonfirmasi'}<Button
						disabled={pending}
						onclick={prepareItems}
					>
						<PackageCheck />Siapkan barang
					</Button>{:else if reservation.status === 'Siap diambil'}<Button
						onclick={() => (convertOpen = true)}
					>
						<ShoppingBasket />Buat transaksi
					</Button>{/if}
			</div>
		</section>

		<section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
			{#each [{ label: 'Pelanggan', value: reservation.customerName, detail: reservation.customerPhone, icon: UserRound }, { label: 'Tanggal mulai', value: formatDate(reservation.startDate), detail: `Ambil pukul ${reservation.pickupTime}`, icon: CalendarDays }, { label: 'Tanggal kembali', value: formatDate(reservation.returnDate), detail: 'Estimasi pengembalian', icon: Clock3 }, { label: 'Estimasi', value: rupiah(subtotal), detail: `Deposit ${rupiah(reservation.deposit)}`, icon: FileText }] as stat (stat.label)}
				<Card.Root class="py-5">
					<Card.Content class="flex items-start justify-between px-5">
						<div class="min-w-0">
							<p class="text-sm text-muted-foreground">{stat.label}</p>
							<p class="mt-2 truncate text-base font-bold">{stat.value}</p>
							<p class="mt-1 truncate text-xs text-muted-foreground">{stat.detail}</p>
						</div>
						<span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
							<stat.icon class="size-5" />
						</span>
					</Card.Content>
				</Card.Root>
			{/each}
		</section>

		<div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
			<Card.Root>
				<Card.Header>
					<Card.Title>Barang dipesan</Card.Title><Card.Description>
						{reservation.items.reduce((total, item) => total + item.quantity, 0)} unit dalam {reservation
							.items.length} jenis barang.
					</Card.Description>
				</Card.Header><Card.Content class="px-0">
					<div class="overflow-x-auto">
						<Table.Root>
							<Table.Header>
								<Table.Row>
									<Table.Head>Barang</Table.Head><Table.Head>Jumlah</Table.Head><Table.Head>
										Harga paket
									</Table.Head><Table.Head>Subtotal</Table.Head>
								</Table.Row>
							</Table.Header><Table.Body>
								{#each reservation.items as item (item.id)}<Table.Row>
										<Table.Cell>
											<p class="font-medium">{item.productName}</p>
											<p class="text-xs text-muted-foreground">{item.variantName}</p>
										</Table.Cell><Table.Cell>{item.quantity}</Table.Cell><Table.Cell>
											{rupiah(item.packagePrice)}
										</Table.Cell><Table.Cell class="font-medium">
											{rupiah(item.packagePrice * item.quantity)}
										</Table.Cell>
									</Table.Row>{/each}
							</Table.Body>
						</Table.Root>
					</div>
				</Card.Content><Card.Footer class="justify-end border-t">
					<div class="w-full max-w-xs space-y-2 text-sm">
						<div class="flex justify-between">
							<span class="text-muted-foreground">Estimasi sewa</span><strong>
								{rupiah(subtotal)}
							</strong>
						</div>
						<div class="flex justify-between">
							<span class="text-muted-foreground">Deposit</span><strong>
								{rupiah(reservation.deposit)}
							</strong>
						</div>
					</div>
				</Card.Footer>
			</Card.Root>

			<div class="space-y-4">
				<Card.Root>
					<Card.Header><Card.Title>Informasi pelanggan</Card.Title></Card.Header><Card.Content
						class="space-y-3 text-sm"
					>
						<div class="flex gap-3">
							<UserRound class="mt-0.5 size-4 text-muted-foreground" />
							<div>
								<p class="font-medium">{reservation.customerName}</p>
								<p class="text-muted-foreground">ID {reservation.customerId}</p>
							</div>
						</div>
						<div class="flex gap-3">
							<Phone class="mt-0.5 size-4 text-muted-foreground" />
							<p>{reservation.customerPhone}</p>
						</div>
					</Card.Content>
				</Card.Root>
				<Card.Root>
					<Card.Header><Card.Title>Catatan internal</Card.Title></Card.Header><Card.Content>
						<p class="text-sm text-muted-foreground">{reservation.notes || 'Tidak ada catatan.'}</p>
					</Card.Content>
				</Card.Root>
				{#if !['Dikonversi', 'Dibatalkan'].includes(reservation.status)}<Button
						variant="outline"
						class="w-full text-destructive hover:text-destructive"
						onclick={() => (cancelOpen = true)}
					>
						<X />Batalkan reservasi
					</Button>{/if}
			</div>
		</div>
	</div>

	<Dialog.Root bind:open={cancelOpen}>
		<Dialog.Content>
			<Dialog.Header>
				<Dialog.Title>Batalkan reservasi?</Dialog.Title><Dialog.Description>
					Jadwal dan alokasi stok {reservation.code} akan dilepas.
				</Dialog.Description>
			</Dialog.Header><Dialog.Footer>
				<Button variant="outline" onclick={() => (cancelOpen = false)}>Kembali</Button><Button
					variant="destructive"
					disabled={pending}
					onclick={cancelReservation}
				>
					Batalkan reservasi
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
	<Dialog.Root bind:open={convertOpen}>
		<Dialog.Content>
			<Dialog.Header>
				<Dialog.Title>Buat transaksi dari reservasi?</Dialog.Title><Dialog.Description>
					Data pelanggan, periode, dan {reservation.items.length} jenis barang akan diteruskan ke transaksi
					baru.
				</Dialog.Description>
			</Dialog.Header><Dialog.Footer>
				<Button variant="outline" onclick={() => (convertOpen = false)}>Kembali</Button><Button
					disabled={pending}
					onclick={convertReservation}
				>
					<ShoppingBasket />Lanjutkan
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
{:else}
	<div class="rounded-xl border p-10 text-center">
		<h1 class="text-lg font-semibold">Reservasi tidak ditemukan</h1>
		<p class="mt-1 text-sm text-muted-foreground">ID reservasi tidak tersedia.</p>
		<Button href={resolve('/(app)/reservasi')} class="mt-4"><ArrowLeft />Kembali</Button>
	</div>
{/if}
