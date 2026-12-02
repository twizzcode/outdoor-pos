import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
	// Server modules read process.env directly; Vite only loads .env into import.meta.env.
	for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ''))) {
		if (process.env[key] === undefined) process.env[key] = value;
	}

	return {
		plugins: [
			tailwindcss(),
			sveltekit({
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				adapter: adapter({ regions: ['sin1'] })
			})
		]
	};
});
