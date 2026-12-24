import { escape } from "./markup.js";
import { enhanceFields } from "./fields.js";

// Keep short notices outside the modal and errors inside its live region.
export function notifications(dialog, toast) {
  let current, timer;
  function hide() {
    clearTimeout(timer);
    if (current) current.hidden = true;
    current = null;
  }
  return (message, bad = false) => {
    hide();
    const field = dialog.open && dialog.querySelector("#feedback");
    current = field || toast;
    current.role = bad ? "alert" : "status";
    current.classList.toggle("bad", bad);
    current.textContent = message;
    current.hidden = false;
    if (field && bad) field.scrollIntoView({ block: "nearest" });
    if (!field || !bad) timer = setTimeout(hide, 5000);
  };
}

export function modalForm({ dialog, form, run, notice, reload }) {
  return (title, body, submit, handler, extra = "") => {
    form.innerHTML = `<h2 id="modalTitle">${escape(title)}</h2>${body}<p id="feedback" role="status" hidden></p>
      <footer>${extra}<button type="button" class="cancel" data-action="close">取消</button><button class="primary">${submit}</button></footer>`;
    dialog.setAttribute("aria-labelledby", "modalTitle");
    enhanceFields(form);
    form.onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        const submitter = e.submitter;
        if (submitter) submitter.disabled = true;
        try {
          const message = await handler(Object.fromEntries(new FormData(form)));
          if (typeof message === "function") return message();
          dialog.close();
          if (message) notice(message);
          await reload();
        } finally {
          if (submitter) submitter.disabled = false;
        }
      });
    };
    dialog.showModal();
  };
}
