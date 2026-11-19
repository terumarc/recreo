/* Tailwind only acts on CSS that has @tailwind directives (the panel's). */
module.exports = { plugins: { tailwindcss: { config: "./tailwind.config.cjs" }, autoprefixer: {} } };
