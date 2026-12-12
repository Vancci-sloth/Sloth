/**
 * Lo que el compositor (`Composer.tsx`) decide sin tocar la página: qué hacer con un mensaje que espera a sus adjuntos,
 * y qué mensaje ya enviado trae ↑.
 */

/**
 * Un mensaje mandado con adjuntos aún subiendo (como en T3 Code): espera a que acaben y sale solo. Si alguna subida
 * falla, se suelta sin mandarlo: lo escrito se queda en el campo y el error se ve.
 */
export function trasSubir(subiendo: number, fallo: boolean): 'esperar' | 'mandar' | 'soltar' {
  return fallo ? 'soltar' : subiendo > 0 ? 'esperar' : 'mandar'
}

/**
 * ↑ y ↓ sobre lo que ya mandaste en el hilo, como en una terminal. `enviados` va del más viejo al más nuevo; `indice`
 * cuenta desde el último (0), o es null si aún no se recuerda nada. Devuelve qué poner en el campo (con `indice` null,
 * el campo vuelve a quedar vacío), o `undefined` si la tecla no lleva a ningún lado y debe hacer lo suyo.
 */
export function recordar(enviados: string[], indice: number | null, tecla: 'ArrowUp' | 'ArrowDown'): { indice: number | null; texto: string } | undefined {
  // Sin vacíos ni el mismo mensaje dos veces seguidas («sigue», «sigue»): cada ↑ trae algo distinto.
  const lista = enviados.filter((t, i) => t.trim() && t !== enviados[i - 1])
  if (tecla === 'ArrowDown') {
    if (indice === null) return undefined
    return indice === 0 ? { indice: null, texto: '' } : { indice: indice - 1, texto: lista[lista.length - indice] ?? '' }
  }
  const siguiente = indice === null ? 0 : indice + 1
  const texto = lista[lista.length - 1 - siguiente]
  return texto === undefined ? undefined : { indice: siguiente, texto }
}
