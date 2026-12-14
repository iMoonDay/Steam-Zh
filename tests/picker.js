export async function pick(field, value) {
  await field.click();
  await field
    .page()
    .locator(`#pickerOptions [role=option][value="${value}"]`)
    .click();
}
