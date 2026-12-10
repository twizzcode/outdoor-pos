<script lang="ts">
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import * as Card from '#lib/components/ui/card';
	import { TentTree } from '@lucide/svelte';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Masuk — OutdoorPOS</title></svelte:head>

<main class="grid min-h-screen place-items-center bg-muted/30 p-4">
	<Card.Root class="w-full max-w-md">
		<Card.Header class="text-center">
			<span
				class="mx-auto mb-2 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground"
			>
				<TentTree />
			</span>
			<Card.Title>Masuk ke OutdoorPOS</Card.Title>
			<Card.Description>Gunakan akun administrator toko.</Card.Description>
		</Card.Header>
		<Card.Content>
			<form
				method="POST"
				action={`?/login&redirectTo=${encodeURIComponent(data.redirectTo)}`}
				class="space-y-4"
			>
				<div>
					<Label for="email" class="mb-2">Email</Label>
					<Input
						id="email"
						name="email"
						type="email"
						value={form?.email ?? ''}
						autocomplete="email"
						required
					/>
				</div>
				<div>
					<Label for="password" class="mb-2">Kata sandi</Label>
					<Input
						id="password"
						name="password"
						type="password"
						autocomplete="current-password"
						required
					/>
				</div>
				{#if form?.message}<p class="text-sm text-destructive" role="alert">{form.message}</p>{/if}
				<Button type="submit" class="w-full">Masuk</Button>
			</form>
		</Card.Content>
	</Card.Root>
</main>
