// Evaluate EXPR after boot and print the JSON result.
export default async function (page) {
  await page.goto(process.env.URL_PATH ?? '/');
  await page.waitFor('window.__ready === true', 60000);
  if (process.env.WAIT) await page.wait(Number(process.env.WAIT));
  console.log(JSON.stringify(await page.eval(process.env.EXPR), null, 1));
}
