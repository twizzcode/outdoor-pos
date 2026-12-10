<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import {
		Archive,
		BarChart3,
		CalendarClock,
		ClipboardPlus,
		LayoutDashboard,
		LogOut,
		PackageCheck,
		RotateCcw,
		Settings,
		ShoppingBasket,
		TentTree,
		Users
	} from '@lucide/svelte';
	import * as Sidebar from '#lib/components/ui/sidebar';
	import { Badge } from '#lib/components/ui/badge';
	import { Avatar, AvatarFallback } from '#lib/components/ui/avatar';
	import type { User } from 'better-auth';

	let { user }: { user: User } = $props();
	const initials = $derived(
		user.name
			.split(/\s+/)
			.map((part) => part[0])
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);

	const mainItems = [
		{ title: 'Dashboard', href: '/dashboard', route: '/(app)/dashboard', icon: LayoutDashboard },
		{ title: 'Reservasi', href: '/reservasi', route: '/(app)/reservasi', icon: CalendarClock },
		{ title: 'Transaksi', href: '/transaksi', route: '/(app)/transaksi', icon: ShoppingBasket },
		{ title: 'Pengembalian', href: '/pengembalian', route: '/(app)/pengembalian', icon: RotateCcw },
		{ title: 'Perawatan', href: '/perawatan', route: '/(app)/perawatan', icon: PackageCheck },
		{ title: 'Pelanggan', href: '/pelanggan', route: '/(app)/pelanggan', icon: Users },
		{ title: 'Laporan', href: '/laporan', route: '/(app)/laporan', icon: BarChart3 },
		{ title: 'Semua Barang', href: '/inventaris', route: '/(app)/inventaris', icon: Archive },
		{
			title: 'Tambah Barang',
			href: '/inventaris/tambah',
			route: '/(app)/inventaris/tambah',
			icon: ClipboardPlus
		}
	] as const;
</script>

<Sidebar.Root collapsible="icon" variant="inset">
	<Sidebar.Header class="border-b">
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" tooltipContent="OutdoorPOS">
					{#snippet child({ props })}
						<a href={resolve('/(app)/dashboard')} {...props}>
							<span
								class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"
							>
								<TentTree class="size-5" />
							</span>
							<span class="grid flex-1 text-left leading-tight">
								<span class="truncate font-semibold">OutdoorPOS</span>
								<span class="truncate text-xs text-muted-foreground">Manajemen Rental</span>
							</span>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>

	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.GroupLabel>Operasional</Sidebar.GroupLabel>
			<Sidebar.GroupContent>
				<Sidebar.Menu>
					{#each mainItems as item (item.href)}
						<Sidebar.MenuItem>
							<Sidebar.MenuButton
								isActive={page.url.pathname === item.href ||
									(page.url.pathname.startsWith(`${item.href}/`) &&
										!(item.href === '/inventaris' && page.url.pathname === '/inventaris/tambah'))}
								tooltipContent={item.title}
							>
								{#snippet child({ props })}
									<a href={resolve(item.route)} {...props}>
										<item.icon />
										<span>{item.title}</span>
									</a>
								{/snippet}
							</Sidebar.MenuButton>
						</Sidebar.MenuItem>
					{/each}
				</Sidebar.Menu>
			</Sidebar.GroupContent>
		</Sidebar.Group>
	</Sidebar.Content>

	<Sidebar.Footer class="border-t">
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton aria-disabled="true" tooltipContent="Pengaturan — Segera">
					<Settings />
					<span>Pengaturan</span>
					<Badge variant="outline" class="ml-auto group-data-[collapsible=icon]:hidden">
						Segera
					</Badge>
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" tooltipContent={user.name}>
					<Avatar class="size-8 rounded-lg">
						<AvatarFallback class="rounded-lg">{initials}</AvatarFallback>
					</Avatar>
					<span class="grid flex-1 text-left leading-tight">
						<span class="truncate font-medium">{user.name}</span>
						<span class="truncate text-xs text-muted-foreground">{user.email}</span>
					</span>
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
			<Sidebar.MenuItem>
				<form method="POST" action="/login?/logout">
					<Sidebar.MenuButton tooltipContent="Keluar">
						{#snippet child({ props })}
							<button {...props} type="submit" aria-label="Keluar">
								<LogOut />
								<span class="group-data-[collapsible=icon]:hidden">Keluar</span>
							</button>
						{/snippet}
					</Sidebar.MenuButton>
				</form>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>
	<Sidebar.Rail />
</Sidebar.Root>
