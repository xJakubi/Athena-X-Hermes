/**
 * How a message was meant, read on this machine from its wording alone. It never leaves the app and costs no
 * tokens. Being wrong must be harmless, so anything unclear is plain and he simply gets to work.
 */
export type Tone = 'big' | 'cheer' | 'hurry' | 'mad' | 'plain' | 'question' | 'thanks' | 'weary'

const MAD =
  /\b(wtf|wth|ffs|omg stop|useless|stupid|dumb|idiot|garbage|trash|crap|shit\w*|fuck\w*|damn|terrible|horrible|ridiculous|hate (this|it|you)|sick of|fed up|are you (serious|kidding)|you broke|you ruined|for the last time|i (already )?(told|said) you)\b/g
const WRONG =
  /\b(wrong|still (not|broken|doesn'?t|isn'?t|fails?|the same)|not working|doesn'?t work|didn'?t work|broken again|again\?|undo (this|that|it)|why (did|would) you|stop (it|that|doing)|that'?s not what)\b/g
const THANKS = /\b(thanks?|thank you|thx|tysm|ty|appreciate|good job|well done|great (job|work)|love (it|this|you))\b/g
const CHEER =
  /\b(perfect|awesome|amazing|nice|great|cool|wow|insane|sick|beautiful|fantastic|excellent|let'?s go+|yay|lol|lmao|haha\w*|finally works?|it works)\b|[😀-😎😍🥰🤩🎉🔥❤👏🙌]/gu
const HURRY = /\b(asap|urgent\w*|hurry|quick(ly)?|right now|immediately|deadline)\b/g
const WEARY = /\b(so tired|i'?m tired|exhausted|need sleep|going to bed|good ?night|gn|long day|brain ?dead)\b/g

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0

export function readTone(message: string): Tone {
  // Quoted text, code and links are what the message is about, not how it is said.
  const said = message.replace(/```[\s\S]*?(```|$)|`[^`]*`|https?:\/\/\S+|"[^"]*"|“[^”]*”/g, ' ').trim()
  const text = said.toLowerCase().replace(/’/g, "'")
  const words = text.split(/\s+/).filter(Boolean).length

  if (!words) {
    return 'plain'
  }

  const letters = said.match(/\p{L}/gu)?.length ?? 0
  const capitals = said.match(/\p{Lu}/gu)?.length ?? 0
  const shouting = letters >= 10 && capitals / letters > 0.7
  const loud = /[!?]{3,}/.test(said)

  // One harsh word in a long, careful brief is not anger.
  const calm = words > 40 ? 40 / words : 1
  const negated = count(text, /\b(not|isn'?t|no|never|don'?t) (\w+ )?(good|great|nice|cool|perfect|love|work\w*)\b/g)
  const anger =
    (count(text, MAD) * 2 + count(text, WRONG) + negated) * calm + (shouting ? 1.5 : 0) + (loud && shouting ? 0.5 : 0)
  const joy = (count(text, THANKS) * 1.5 + count(text, CHEER)) * calm - negated

  if (anger >= 1.5 && anger > joy) {
    return 'mad'
  }

  if (count(text, WEARY) && words < 40) {
    return 'weary'
  }

  if (count(text, THANKS) && joy >= 1.2 && words < 30) {
    return 'thanks'
  }

  if (joy >= 1 && anger < 1) {
    return 'cheer'
  }

  if (count(text, HURRY) && words < 60) {
    return 'hurry'
  }

  if (words > 90) {
    return 'big'
  }

  return text.endsWith('?') && words < 30 ? 'question' : 'plain'
}
