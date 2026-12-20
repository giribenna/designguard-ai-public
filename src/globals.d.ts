/** App version from package.json, shown in Help so you can check which version is running. */
declare const __APP_VERSION__: string;

/** Small "buy me a coffee" helper loaded from public/coffee.js. */
interface Window { CoffeeNudge?: { open(): void; win(): void } }
