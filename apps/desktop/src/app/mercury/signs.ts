/** The signs that rain: the half-width katakana, digits and marks of the film. */
export const RAIN = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789Z:=*+-<>|'

export const rainSign = (): string => RAIN[Math.floor(Math.random() * RAIN.length)]!

export const between = (low: number, high: number): number => low + Math.random() * (high - low)

export const MONO = "'Geist Mono', monospace"
export const RAIN_FONT = "'Geist Mono', 'MS Gothic', 'Yu Gothic UI', monospace"
