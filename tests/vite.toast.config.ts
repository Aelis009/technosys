import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// Standalone fixture: no application routes, server functions, database, or providers.
export default defineConfig({ plugins: [tailwindcss()] });
