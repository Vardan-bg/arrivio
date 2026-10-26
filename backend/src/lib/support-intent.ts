const localizedHandoff = [
  /^(?:quiero|necesito|quisiera)(?: hablar con)? (?:un |una )?(?:humano|humana|persona|agente)(?:,? por favor)?$/u,
  /^je (?:veux|voudrais|souhaite)(?: parler (?:à|avec))? (?:un |une )?(?:humain|personne|agent)(?:,? s'il vous plaît)?$/u,
  /^(?:(?:я )?хочу (?:поговорить|говорить) с|соедините (?:меня )?с) (?:человеком|оператором)(?:,? пожалуйста)?$/u,
  /^(?:ուզում եմ խոսել (?:մարդու|օպերատորի) հետ|(?:կապիր|կապեք) ինձ (?:մարդու|օպերատորի) հետ)(?:,? խնդրում եմ)?$/u,
];

/** Control decisions are shared by the inbox and answer engine. Never match quoted or negated requests. */
export function supportControlIntent(message: string): 'handoff' | 'stopped' | null {
  const text = message
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (
    /^(?:please )?(?:stop|stop replying|no more bot|opt out|unsubscribe|disable (?:the )?bot)(?: please)?[.!?]*$/.test(
      text,
    )
  )
    return 'stopped';
  const unquoted = text.replace(/["“«`][^"”»`]*["”»`]/g, '').replace(/(^|\s)'[^']+'/g, '$1');
  const direct = unquoted.replace(/^[¿¡]+|[.!?։]+$/gu, '').trim();
  if (localizedHandoff.some((pattern) => pattern.test(direct))) return 'handoff';
  // Questions about takeover and statements declining it are not requests to transfer.
  if (/^(?:if|suppose|why|when|what if|do i|would i|should i|are you|is this)\b/.test(unquoted))
    return null;
  return unquoted.split(/[,;.!?]|\bbut\b/).some((clause) => {
    if (
      /\b(?:don't|do not|not|never|without|instead of|avoid)\b.{0,55}\b(?:human|person|agent|someone)\b/.test(
        clause,
      )
    )
      return false;
    return /^(?:human|real person|support agent)(?: please| now)?\s*$|\b(?:i (?:want|need|prefer|would like)|i'd like)\s+(?:to (?:speak|talk|connect|transfer|contact|reach)\s+(?:to|with)\s+)?(?:a |an )?(?:human|(?:real )?person|(?:support )?agent)\b|\b(?:speak|talk|connect|transfer|contact|reach)\b.{0,30}\b(?:a human|a person|an agent|someone)\b/.test(
      clause.trim(),
    );
  })
    ? 'handoff'
    : null;
}

/** Public password instructions are allowed; credential values never enter model context/history. */
export function containsSupportSecret(text: string): boolean {
  return /(?:my )?password["']?\s*(?:is\b|[:=])|authorization["']?\s*:|bearer\s+|(?:api[_ -]?key|token(?:[_ -]hash)?|secret|otp|recovery code)["']?\s*(?:is\b|[:=])|card number|(?:https?:\/\/\S*[?&#](?:token|code|key)=)/i.test(
    text,
  );
}
