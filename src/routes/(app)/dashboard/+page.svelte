<script lang="ts">
	import {
		ArrowRight,
		Box,
		CalendarDays,
		ClipboardPlus,
		PackageCheck,
		RotateCcw,
		ShoppingBag,
		TriangleAlert,
		Wrench
	} from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button';
	import * as Card from '#lib/components/ui/card';
	import { Progress } from '#lib/components/ui/progress';
	import { Badge } from '#lib/components/ui/badge';
	import StatusBadge from '#lib/components/status-badge.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const dashboard = $derived(data.dashboard);
	const stats = $derived([
		{
			label: 'Total produk',
			value: dashboard.summary.products,
			detail: `${dashboard.summary.total} unit terdaftar`,
			icon: Box
		},
		{
			label: 'Unit tersedia',
			value: dashboard.summary.available,
			detail: `${dashboard.summary.total ? Math.round((dashboard.summary.available / dashboard.summary.total) * 100) : 0}% dari total unit`,
			icon: PackageCheck
		},
		{
			label: 'Sedang disewa',
			value: dashboard.summary.rented,
			detail: 'Unit pada transaksi aktif',
			icon: ShoppingBag
		},
		{
			label: 'Perlu perawatan',
			value: dashboard.summary.maintenance,
			detail: 'Unit atau barang perlu tindakan',
			icon: Wrench
		}
	]);

	const distribution = $derived(
		[
			{ label: 'Tersedia', value: dashboard.summary.available },
			{ label: 'Disewa', value: dashboard.summary.rented },
			{ label: 'Dipesan', value: dashboard.summary.reserved },
			{ label: 'Perawatan', value: dashboard.summary.maintenance }
		].map((item) => ({
			...item,
			percentage: dashboard.summary.total
				? Math.round((item.value / dashboard.summary.total) * 100)
				: 0
		}))
	);

	const activities = $derived(dashboard.activities);

	const today = new Intl.DateTimeFormat('id-ID', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'Asia/Jakarta'
	}).format(new Date());
</script>

<svelte:head><title>Dashboard — OutdoorPOS</title></svelte:head>

<div class="space-y-6">
	<section class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
		<div>
			<p class="mb-1 text-sm text-muted-foreground">Ringkasan operasional</p>
			<h1 class="text-2xl font-bold tracking-tight md:text-3xl">Selamat datang kembali</h1>
			<p class="mt-1 text-sm text-muted-foreground">Pantau inventaris rental dari satu tempat.</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Badge variant="outline" class="h-9 gap-2 px-3 font-normal">
				<CalendarDays class="size-4" />{today}
			</Badge>
			<Button href="/inventaris/tambah"><ClipboardPlus />Tambah Barang</Button>
		</div>
	</section>

	<section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan inventaris">
		{#each stats as stat (stat.label)}
			<Card.Root class="py-5">
				<Card.Content class="flex items-start justify-between px-5">
					<div>
						<p class="text-sm text-muted-foreground">{stat.label}</p>
						<p class="mt-2 text-3xl font-bold tracking-tight">{stat.value}</p>
						<p class="mt-1 text-xs text-muted-foreground">{stat.detail}</p>
					</div>
					<span class="flex size-10 items-center justify-center rounded-xl bg-muted">
						<stat.icon class="size-5" />
					</span>
				</Card.Content>
			</Card.Root>
		{/each}
	</section>

	<section class="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
		<Card.Root>
			<Card.Header>
				<Card.Title>Kondisi inventaris</Card.Title>
				<Card.Description>
					Distribusi {dashboard.summary.total} unit yang tercatat saat ini.
				</Card.Description>
			</Card.Header>
			<Card.Content class="space-y-5">
				{#each distribution as item (item.label)}
					<div>
						<div class="mb-2 flex items-center justify-between text-sm">
							<span class="font-medium">{item.label}</span>
							<span class="text-muted-foreground">{item.value} unit · {item.percentage}%</span>
						</div>
						<Progress value={item.percentage} class="h-2" />
					</div>
				{/each}
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header>
				<Card.Title>Aktivitas terbaru</Card.Title>
				<Card.Description>Perubahan inventaris terakhir.</Card.Description>
			</Card.Header>
			<Card.Content>
				<div class="space-y-5">
					{#each activities as activity (activity.id)}
						<div class="flex gap-3">
							<span class="mt-1 size-2 shrink-0 rounded-full bg-foreground"></span>
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-medium">{activity.title}</p>
								<p class="text-xs text-muted-foreground">{activity.detail}</p>
							</div>
							<span class="shrink-0 text-xs text-muted-foreground">{activity.time}</span>
						</div>
					{:else}
						<p class="text-sm text-muted-foreground">Belum ada aktivitas.</p>
					{/each}
				</div>
			</Card.Content>
		</Card.Root>
	</section>

	<section class="grid gap-4 lg:grid-cols-[1fr_320px]">
		<Card.Root>
			<Card.Header class="flex-row items-center justify-between">
				<div>
					<Card.Title>Stok perlu perhatian</Card.Title>
					<Card.Description>
						Barang dengan ketersediaan rendah atau sedang dirawat.
					</Card.Description>
				</div>
				<Button href="/inventaris" variant="ghost" size="sm">Lihat semua <ArrowRight /></Button>
			</Card.Header>
			<Card.Content class="space-y-3">
				{#each dashboard.attention as product (product.id)}
					<div class="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center">
						<span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
							<TriangleAlert class="size-5" />
						</span>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium">
								<a href={`/inventaris/${product.id}`} class="hover:underline">{product.name}</a>
							</p>
							<p class="text-xs text-muted-foreground">
								{product.available} tersedia dari {product.stock} unit
							</p>
						</div>
						<StatusBadge status={product.status} />
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">Tidak ada stok yang perlu perhatian.</p>
				{/each}
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header><Card.Title>Aksi cepat</Card.Title></Card.Header>
			<Card.Content class="grid gap-2">
				<Button href="/inventaris/tambah" class="justify-start">
					<ClipboardPlus />Tambah barang
				</Button>
				<Button href="/inventaris" variant="outline" class="justify-start">
					<Box />Lihat inventaris
				</Button>
				<Button href="/pengembalian" variant="outline" class="justify-start">
					<RotateCcw />Catat pengembalian
				</Button>
			</Card.Content>
		</Card.Root>
	</section>
</div>
