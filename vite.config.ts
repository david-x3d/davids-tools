import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "/davids-tools/",
  plugins: [react()],
  worker: { format: "es" },
});
