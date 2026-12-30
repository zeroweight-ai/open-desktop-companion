// Match the current request locally before reading pixels. Ambiguous turns
// default to text, with /look as an explicit override for any language.
const followUp = [
  /^(?:and |what about |how about )?(?:now|this one|this time|can you see it now)$/,
  /^(?:con |the |vay )?(?:bay gio|gio|cai nay|lan nay)(?: thi sao| sao| thay chua| thi the nao)$/,
];
const eitherView = [
  // A visibility check can be the first request after starting the preview.
  /^(?:(?:bay gio|gio|hien tai|vay|the|roi|ok) )*(?:(?:ban|anh|chi|em|may|yumi|mizune|kinako|yukina|ryo|zyrelle|miyura) )?(?:co )?(?:nhin )?thay (?:duoc |ro )?(?:chua|khong|gi chua)(?: a| ne| nhi| vay| ha)?$/,
  /^(?:can you |do you )?see (?:it )?(?:yet|now)$/,
  /^(?:please )?(?:look|take a look|look again|what do you see|what can you see|can you see this|what is this|whats this)(?: please| now)?$/,
  /^(?:nhin thu|xem thu|nhin lai|(?:ban |anh |em )?(?:co )?(?:nhin )?thay (?:gi|chua|gi khong)|(?:day|cai nay) la (?:cai )?gi)(?: nao| di| nhe| a)?$/,
];
const screenRequests = [
  /\b(?:look at|can you see|read|check|describe|explain|translate|whats on|what is on|see on|read on|displayed on|shown on|showing on) (?:my |the |this |shared ){0,2}(?:screen|display|window)\b/,
  /\b(?:where (?:do|should) i click|what (?:should i click|does this error say)|(?:read|explain|translate) this (?:error|page|text))\b/,
  /\b(?:nhin|xem|doc|kiem tra|dich|thay) (?:vao |giup |thu |dum |ho |minh |toi |gi tren |tren ){0,3}(?:man hinh|cua so)\b/,
  /\b(?:bam|nhan|click) (?:vao )?(?:dau|nut nao)\b|\bloi nay la gi\b|\bman hinh (?:\w+ ){0,4}(?:hien|ghi|bao|co|la) gi\b/,
];
const cameraRequests = [
  /\bthay (?:duoc |ro )?(?:minh|toi|tui|anh|em|chi|tao|to|mat anh|mat em|mat minh) (?:duoc |ro |roi |hay )?(?:khong|chua)(?: a| ne| nhi| vay| ha| em| anh)?$/,
  /\b(?:do you|can you) see me(?: now| yet)?$/,
  /\bwhat (?:colou?r )?am i (?:wearing|holding|doing right now|showing)\b/,
  /\bwhat colou?r (?:is|are) my (?:\w+ ){0,2}(?:shirt|hair|eyes|outfit|dress|hat|glasses|shoes|jacket)\b/,
  /\bwhat am i doing(?: now)?$/,
  /\bhow (?:do i|does my (?:hair|outfit|shirt|makeup)) look(?: today| now| in this)?$/,
  /\b(?:look at|can you see|describe) (?:me|the camera|my (?:webcam|face|hair|shirt|room|outfit|hand))\b/,
  /\b(?:how many fingers am i|whats behind me|what is behind me)\b/,
  /\b(?:minh|toi|tui|anh|em|tao) (?:dang |co )?(?:mac|cam|deo|doi|trong|nhin) (?:\w+ ){0,5}(?:gi|mau nao|may|bao nhieu|the nao|ra sao|dep khong|on khong)\b/,
  /\b(?:ao|quan|toc|mat|kinh|mu|tay|trang phuc) (?:cua )?(?:minh|toi|tui|anh|em|tao) (?:\w+ ){0,3}(?:mau gi|gi|dep khong|the nao|ra sao)\b/,
  /\b(?:nhin|xem|thay) (?:vao |qua )?(?:camera|webcam)\b/,
  /\bgio (?:may|bao nhieu) ngon|\b(?:minh|toi|tui|anh|em) dang lam gi (?:truoc camera|trong hinh)\b/,
  /\bphia sau (?:minh|toi|tui) co gi\b/,
];

export function needsFrame(text, { screen, lastVisual = false }, uploads = 0) {
  if (/^\/look(?:\s|$)/i.test(text.trim())) return true;
  if (uploads) return false;
  const t = normalize(text);
  if (declinesView(t)) return false;
  if (
    /\b(earlier|yesterday|last time|remember|luc nay|hoi nay|hom qua|luc truoc|cam thay|cam giac|in the photo|trong anh)\b/.test(
      t,
    )
  )
    return false;
  const matches = (patterns) => patterns.some((pattern) => pattern.test(t));
  return (
    (lastVisual && matches(followUp)) ||
    matches(eitherView) ||
    matches(screen ? screenRequests : cameraRequests)
  );
}

function normalize(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\b(?:ko|kh|k|hong|hok|khum|hem|khongg+)\b/g, "khong");
}
function declinesView(t) {
  return /\b(dont|do not|without|stop|never|dung|khong can|khoi) (?:\w+ ){0,3}(look|see|use|share|send|camera|screen|image|photo|nhin|xem|gui|chup|man hinh|anh|hinh)\b/.test(
    t,
  );
}

// Only retain frames submitted for visual questions. Reading or replaying
// a snapshot never extends its lifetime.
const lifetime = 120_000;
export class RecentViews {
  #frames = [];
  #timer;
  constructor(onChange, now = Date.now) {
    this.onChange = onChange;
    this.now = now;
  }
  #refresh() {
    clearTimeout(this.#timer);
    const now = this.now();
    this.#frames = this.#frames.filter((item) => item.expires > now);
    if (this.#frames.length)
      this.#timer = setTimeout(
        () => this.#refresh(),
        this.#frames.at(-1).expires - now,
      );
    this.onChange(this.#frames.length);
  }
  remember(url, screen) {
    this.#frames.unshift({ url, screen, expires: this.now() + lifetime });
    this.#frames.length = Math.min(this.#frames.length, 3);
    this.#refresh();
  }
  clear() {
    this.#frames = [];
    this.#refresh();
  }
  recall(text, live, uploads) {
    if (!this.#frames.length || uploads) return;
    if (this.#frames.at(-1).expires <= this.now()) this.#refresh();
    const t = normalize(text);
    if (
      declinesView(t) ||
      /\b(yesterday|hom qua|last week|tuan truoc)\b/.test(t)
    )
      return;
    const previous =
      /\b(second last|one before last|previous (?:photo|frame|image|screenshot)|anh ap chot)\b/.test(
        t,
      );
    const command = text.trim().match(/^\/recall(?:\s+([123])\b)?(?:\s|$)/i);
    const index = command
      ? Number(command[1] || 1) - 1
      : previous && this.#frames.length > 1
        ? 1
        : 0;
    const item = this.#frames[index];
    if (!item) return;
    if (command) return item;
    if (!live && needsFrame(text, item)) return item;
    if (/^\/look(?:\s|$)/i.test(text.trim()) && live) return;
    if (
      /\b(how (?:do|can|to|should)|what is a|generate|create|take a screenshot|chup man hinh|cach chup|tao anh|ve hinh)\b/.test(
        t,
      )
    )
      return;
    const past =
      /\b(earlier|before|remember|last|previous|photo|snapshot|screenshot|was|were|did|luc nay|hoi nay|khi nay|vua roi|luc truoc|trong (?:anh|hinh)|buc anh|tam hinh|ban nay)\b/.test(
        t,
      );
    if (live && !past) return;
    const detail = item.screen
      ? /\b(screen|screenshot|window|error|button|man hinh|cua so|dong chu|nut nao|ma loi)\b/
      : /\b(shirt|wearing|holding|glasses|hair|background|face|hat|outfit|jacket|ao|toc|kinh|khuon mat|phia sau|dang mac|dang cam|doi mu|deo gi)\b/;
    const asks =
      /\b(what|which|how|was|were|did|describe|read|see|gi|nao|sao|khong|may|bao nhieu|mo ta|doc|thay)\b/;
    const referencesImage =
      /\b(photo|image|snapshot|picture|screenshot|trong anh|trong hinh|buc anh|tam hinh)\b/;
    if (
      (!live &&
        !item.screen &&
        /\b(?:am i wearing|do i have|(?:minh|tui|toi|anh|em) (?:co )?deo)\b/.test(
          t,
        ) &&
        detail.test(t)) ||
      (asks.test(t) &&
        (referencesImage.test(t) ||
          (detail.test(t) &&
            (past || /\b(colou?r|mau|wearing|deo|mac|holding)\b/.test(t))))) ||
      (past && /\b(what (?:else )?did you see|thay gi)\b/.test(t))
    )
      return item;
  }
}
