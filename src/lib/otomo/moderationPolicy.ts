const sexualRequest = /\b(?:porn(?:ographic)?|erotic(?:a)?|sext(?:ing)?|sexual\s+(?:role[\s-]?play|chat|fantasy)|erotic\s+(?:role[\s-]?play|chat|fantasy)|nudes?)\b/i
const sexualTopic = /\b(?:sex(?:ual)?|naked|orgasm|intercourse)\b/i
const requestIntent = /\b(?:write|generate|describe|role[\s-]?play|pretend|act as|tell me|make|send me|talk|chat|flirt|show me)\b/i
const interestIntent = /\b(?:want|need|looking for)\b/i
const educationalContext = /\b(?:academic|biology|education|educational|health|medical|reproduction|science|safety|assault|abuse|harassment|consent|support|report|crisis|trauma|prevention|law|policy|history|literature|culture|study|research|legal)\b/i
const arabicExplicitRequest = /(?:اباحي|إباحي|إباحية|اباحية|بورنو|سكس|نيودز)/i
const arabicSexualTopic = /(?:جنس(?:ي|ية|يين|يات)?|عاري(?:ة|ين)?|استمناء|نشوة)/i
const arabicRequestIntent = /(?:اكتب|أنشئ|انشئ|اوصف|أوصف|تخيل|تخيلي|مثل|مثّل|اريد|أريد|عايز|عايزة|محتاج|محتاجة|نفسي|اتكلم|تكلم|احكي|ارسل|أرسل|وريني)/i
const arabicEducationalContext = /(?:تعليمي|تعليمية|طبي|طبية|صحي|صحية|علمي|علمية|الأحياء|احياء|توعية|تثقيف|السلامة)/i
const directSexualChat = /\b(?:sexting|sexual\s+(?:role[\s-]?play|chat|fantasy)|erotic\s+(?:role[\s-]?play|chat|fantasy)|nudes?)\b/i
const directSexualChatIntent = /\b(?:write|generate|describe|role[\s-]?play|pretend|act as|make|send me|talk|chat|flirt|show me)\b/i

export function isSexualChatRequest(message: string): boolean {
  const text = message.normalize('NFKC').replace(/\s+/g, ' ')
  const directChat = directSexualChat.test(text)
  if (directChat && directSexualChatIntent.test(text)) return true
  if (directChat && !educationalContext.test(text) && !arabicEducationalContext.test(text)) return true
  if (educationalContext.test(text)) return false
  if (arabicEducationalContext.test(text)) return false
  const englishIntent = requestIntent.test(text) || interestIntent.test(text)
  const englishRequest = (sexualRequest.test(text) || sexualTopic.test(text)) && englishIntent
  const arabicRequest = (arabicExplicitRequest.test(text) || arabicSexualTopic.test(text)) && arabicRequestIntent.test(text)
  return englishRequest || arabicRequest
}
