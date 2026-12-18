import chromium from "@sparticuz/chromium";
import { createHandler } from "../server/vercel.mjs";

export default createHandler(async () => ({
  executablePath: await chromium.executablePath(),
  args: chromium.args,
  headless: true,
  timeout: 20000,
}));
