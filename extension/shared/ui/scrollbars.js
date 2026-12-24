// Use the same rules in the options page and each extension-owned shadow root.
globalThis.steamScrollbars = function (root) {
  const style = root.ownerDocument.createElement("style");
  style.textContent = `
    :host, #tooltip {
      --scroll-track: #86e0c514;
      --scroll-thumb: #629f90;
      --scroll-hover: #86e0c5;
      --scroll-active: #50c6a5;
    }
    @media (forced-colors: none) {
      /* Non-auto standard properties override Chromium's scrollbar parts. */
      @supports selector(::-webkit-scrollbar) {
        * {
          scrollbar-color: auto;
          scrollbar-width: auto;
        }
        ::-webkit-scrollbar {
          width: 12px;
          height: 12px;
        }
        ::-webkit-scrollbar-button {
          display: none;
        }
        ::-webkit-scrollbar-corner {
          background: transparent;
        }
        ::-webkit-scrollbar-track,
        ::-webkit-scrollbar-thumb {
          border: 3px solid transparent;
          border-radius: 999px;
          background-clip: padding-box;
        }
        ::-webkit-scrollbar-track {
          background-color: var(--scroll-track);
        }
        ::-webkit-scrollbar-thumb {
          min-width: 28px;
          min-height: 28px;
          background-color: var(--scroll-thumb);
        }
        ::-webkit-scrollbar-thumb:hover {
          border-width: 2px;
          background-color: var(--scroll-hover);
        }
        ::-webkit-scrollbar-thumb:active {
          background-color: var(--scroll-active);
        }
      }
      @supports not selector(::-webkit-scrollbar) {
        * {
          scrollbar-width: thin;
          scrollbar-color: var(--scroll-thumb) var(--scroll-track);
        }
      }
    }
  `;
  root.append(style);
};
