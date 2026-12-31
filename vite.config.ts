import { defineConfig } from "vite";
export default defineConfig({
  // Only the separate single-file demo builder can include simulation data.
  define: { __OFFLINE_DEMO__: "false" },
  plugins: [
    {
      name: "exclude-offline-demo",
      apply: "build",
      generateBundle(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== "chunk") continue;
          const includesSamples = Object.entries(file.modules).some(
            ([id, mod]) =>
              id.endsWith("/src/offline.ts") && mod.renderedLength > 0,
          );
          if (
            includesSamples ||
            /demoV1|demo0|demo mode|machine simulator|simulated users ahead|claim simulated reward/i.test(
              file.code,
            )
          ) {
            this.error(
              "Offline demonstration content found in " + file.fileName,
            );
          }
        }
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          supabase: ["@supabase/supabase-js"],
          react: ["react", "react-dom/client"],
        },
      },
    },
  },
});
