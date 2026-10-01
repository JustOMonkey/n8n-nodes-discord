import { configWithoutCloudSupport } from '@n8n/node-cli/eslint';

export default [
	...configWithoutCloudSupport,
	{
		files: ['package.json'],
		rules: {
			// discord.js is the core of this package, which is therefore self-hosted only (see README).
			'@n8n/community-nodes/no-runtime-dependencies': 'off',
		},
	},
];
