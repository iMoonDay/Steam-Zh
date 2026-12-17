// Shared by the page scanner and service worker, including after an extension
// update while a wishlist tab is still running the previous content script.
globalThis.steamWishlistPrice = (() => {
  const free =
    /^(?:免费(?:开玩|游玩|畅玩|遊玩)?|免費(?:開玩|遊玩|暢玩)?|free(?: to play)?)$/i;
  const currency =
    /(?:[A-Z]{0,3}\p{Sc}|USD|CNY|RMB|HKD|TWD|JPY|EUR|GBP|AUD|CAD|CHF|NOK|SEK|PLN|BRL|INR|IDR|RUB|KRW|VND|THB|AED|SAR|ZAR|KWD|QAR|MYR|MXN|SGD|NZD|CLP|COP|PEN|PHP|UAH|KZT|ILS|Rp|RM|kr|zł|руб\.?|S\/\.?|元|円|%)/giu;
  return (text) => {
    const value = text.normalize("NFKC").trim();
    if (free.test(value)) return true;
    // Require an actual currency/discount marker. Numbers can be game names.
    const amount = value.replace(currency, "");
    return (
      amount !== value && /\d/.test(amount) && /^[\d\s.,'’+−–-]+$/.test(amount)
    );
  };
})();
