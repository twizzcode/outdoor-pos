<script lang="ts">
	import { deserialize } from '$app/forms';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { ArrowLeft, Users } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button';
	import CustomerForm from '#lib/components/customer-form.svelte';
	import type { PageProps } from './$types';
	import type { Customer } from '#lib/customers/types';

	let { data }: PageProps = $props();
	function initialCustomer() {
		return data.customer;
	}
	const customer = initialCustomer();
	const customerId = customer.id;
	const detailRoute = resolve('/(app)/pelanggan/[id]', { id: customerId });

	async function save(value: Customer) {
		const body = new FormData();
		body.set('customer', JSON.stringify(value));
		const response = await fetch('', {
			method: 'POST',
			body,
			headers: { accept: 'application/json' }
		});
		const result = deserialize<never, { message: string }>(await response.text());
		if (result.type !== 'redirect')
			return result.type === 'failure'
				? (result.data?.message ?? 'Perubahan gagal disimpan')
				: 'Perubahan gagal disimpan';
		toast.success('Perubahan pelanggan disimpan', {
			description: value.name
		});
		await goto(detailRoute);
	}
</script>

<svelte:head><title>Edit {customer?.name ?? 'Pelanggan'} — OutdoorPOS</title></svelte:head>

{#if customer}<div class="mx-auto max-w-4xl space-y-6">
		<section class="flex items-start gap-3">
			<Button href={detailRoute} variant="ghost" size="icon" aria-label="Kembali">
				<ArrowLeft />
			</Button>
			<div>
				<p class="mb-1 text-sm text-muted-foreground">{customer.code}</p>
				<h1 class="text-2xl font-bold tracking-tight md:text-3xl">Edit pelanggan</h1>
				<p class="mt-1 text-sm text-muted-foreground">
					Perbarui identitas, kontak, status, dan catatan.
				</p>
			</div>
		</section>
		<CustomerForm {customer} cancelHref={detailRoute} onSave={save} />
	</div>{:else}<div class="flex min-h-[60vh] flex-col items-center justify-center text-center">
		<Users class="mb-4 size-10 text-muted-foreground" />
		<h1 class="text-xl font-semibold">Pelanggan tidak ditemukan</h1>
		<Button href={resolve('/(app)/pelanggan')} class="mt-5"><ArrowLeft />Kembali</Button>
	</div>{/if}
