// bootstrap/start — imported first by app.js, so every use case is wired before any screen
// module runs (some read settings while they load).
import { bootstrap } from "./main.js";

bootstrap();
