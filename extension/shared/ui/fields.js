// Keep the original input as the form field, keyboard target and event source.
const notify = (input, type) =>
  input.dispatchEvent(new Event(type, { bubbles: true }));
function action(label, text) {
  const button = document.createElement("button");
  button.type = "button";
  button.ariaLabel = label;
  button.textContent = text;
  return button;
}

function stepper(input) {
  const wrap = document.createElement("span");
  wrap.className = "ui-stepper";
  const label =
    input.ariaLabel || input.labels[0]?.firstChild.textContent.trim() || "数值";
  const minus = action("减少" + label, "−"),
    plus = action("增加" + label, "+");
  const parent = input.closest("label");
  if (parent) {
    input.id ||= "ui-number-" + ++nextId;
    parent.htmlFor = input.id;
  }
  input.before(wrap);
  wrap.append(minus, input, plus);
  function sync() {
    const n = input.valueAsNumber;
    minus.disabled =
      input.disabled || (input.min !== "" && n <= Number(input.min));
    plus.disabled =
      input.disabled || (input.max !== "" && n >= Number(input.max));
  }
  function step(direction) {
    const before = input.value;
    if (direction > 0) input.stepUp();
    else input.stepDown();
    if (input.value === before) return false;
    notify(input, "input");
    return true;
  }
  for (const [button, direction] of [
    [minus, -1],
    [plus, 1],
  ]) {
    let delay,
      repeat,
      changed = false;
    button.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      changed = false;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      delay = setTimeout(() => {
        const tick = () => {
          if (!button.isConnected || button.disabled || !step(direction))
            return clearInterval(repeat);
          changed = true;
        };
        repeat = setInterval(tick, 85);
        tick();
      }, 390);
    };
    button.onlostpointercapture = () => {
      clearTimeout(delay);
      clearInterval(repeat);
      if (changed) notify(input, "change");
    };
    button.onclick = (e) => {
      e.preventDefault();
      if (!changed || !e.detail) {
        input.focus({ preventScroll: true });
        if (step(direction)) notify(input, "change");
      }
      changed = false;
    };
  }
  input.addEventListener("input", sync);
  sync();
}

function clearButton(input) {
  const wrap = document.createElement("span");
  wrap.className = "ui-search";
  const clear = action(
    "清空" + (input.ariaLabel || input.labels[0]?.textContent.trim() || "搜索"),
    "",
  );
  clear.className = "ui-clear";
  clear.onpointerdown = (e) => e.preventDefault();
  clear.onclick = (e) => {
    e.preventDefault();
    input.value = "";
    input.focus({ preventScroll: true });
    notify(input, "input");
    notify(input, "change");
  };
  input.before(wrap);
  wrap.append(input, clear);
}

export function enhanceFields(root) {
  for (const input of root.querySelectorAll(
    "input[type=number],input[type=search]",
  )) {
    if (input.closest(".ui-stepper,.ui-search")) continue;
    if (input.type === "number") stepper(input);
    else clearButton(input);
  }
}

function reason(field) {
  const v = field.validity;
  if (v.badInput) return "请输入有效的数字";
  if (v.valueMissing)
    return field.type === "radio" ? "请选择一项" : "请填写此项";
  if (v.typeMismatch && field.type === "url")
    return "请输入完整的网址，例如 https://example.com";
  if (v.patternMismatch && field.name?.toLowerCase() === "appid")
    return "AppID 须为 1 至 10 位正整数";
  if (v.tooShort) return "至少输入 " + field.minLength + " 个字符";
  if (v.rangeOverflow || v.rangeUnderflow || v.stepMismatch)
    return "请输入 " + field.min + " 至 " + field.max + " 之间的整数";
  return field.validationMessage;
}

let nextId = 0;
function showError(field) {
  let message = document.getElementById(
    field.getAttribute("aria-errormessage"),
  );
  if (field.validity.valid) {
    message?.remove();
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-errormessage");
    return;
  }
  if (!message) {
    message = document.createElement("small");
    message.id = "ui-error-" + ++nextId;
    message.className = "ui-error";
    message.role = "alert";
    const parent = field.closest(".ui-stepper,.record") || field;
    parent.after(message);
    field.setAttribute("aria-errormessage", message.id);
  }
  field.setAttribute("aria-invalid", "true");
  message.textContent = reason(field);
}
export function inlineValidation() {
  let first;
  document.addEventListener(
    "invalid",
    (event) => {
      const field = event.target;
      if (!field.matches("input,textarea")) return;
      event.preventDefault();
      const group =
        field.type === "radio" && field.form?.elements.namedItem(field.name);
      if (group?.length && group[0] !== field) return;
      showError(field);
      if (first) return;
      first = field;
      // A single submit can dispatch several invalid events in separate microtasks.
      setTimeout(() => {
        const field = first;
        first = null;
        if (!field.isConnected || field.validity.valid) return;
        field.focus();
        field.scrollIntoView({ block: "nearest" });
      }, 0);
    },
    true,
  );
  document.addEventListener(
    "input",
    ({ target }) => {
      if (target.type === "radio" && target.form) {
        for (const field of target.form.querySelectorAll(
          "input[type=radio][aria-invalid]",
        ))
          showError(field);
      } else if (target.matches("[aria-errormessage]")) showError(target);
    },
    true,
  );
}
