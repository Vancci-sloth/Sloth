/**
 * Lo que añade a la interfaz la carpeta `privado/` de la raíz, que no está en el repo público (su `LEEME.md`): el plan de
 * pago del proveedor `sloth` (como en `server/extras.ts`). Sin ella, nada de esto sale: ni el modo «Premium», ni el plan
 * en Opciones, ni sus modelos de imagen. Se lee al dibujar, nunca al cargar un módulo: lo privado importa módulos de aquí.
 */
import type { ComponentType } from 'react'
import { PROVEEDORES, type Proveedor } from '../../shared/providers'
import type { Model } from '../../shared/types'

/** Un modelo de imagen del plan, con su prefijo (`sloth:…`): su logo, lo que cuesta cada una y si edita. */
export interface ImagenWeb {
  value: string
  label: string
  logo: string
  marca: string
  usd: number
  edita: boolean
}

export interface ExtrasWeb {
  /** El plan: en «Premium» del selector de modelos y, en cuadrícula, en su sitio de Opciones → Agentes. */
  Plan: ComponentType<{ cuadricula?: boolean }>
  /** Lleva al plan, junto a los selectores de modelo de Imágenes, Modelos 3D y Modelos UGC. */
  BotonPlan: ComponentType<{ models: Model[] }>
  /** Encima del compositor con un modelo del plan, mientras el plan no esté activo. */
  AvisoPlan: ComponentType<{ onFalta?(falta?: boolean): void }>
  /** Lo que gasta, en Opciones (solo en desarrollo). */
  Uso?: ComponentType
  imagenes: ImagenWeb[]
  /** La dirección del logo de una marca (`Logos.tsx`), o nada si no es suya. */
  logo(de: string): string | undefined
}

// Vite la junta al compilar: sin la carpeta, es `{}`. Fuera de Vite (las pruebas de Node) no hay `import.meta.env`.
const modulos = import.meta.env ? import.meta.glob<{ default: ExtrasWeb }>('../../privado/web.tsx', { eager: true }) : {}

export const EXTRAS: ExtrasWeb | undefined = Object.values(modulos)[0]?.default

/** Los proveedores que se enseñan: el del plan, solo con `privado/`. */
export const PROVEEDORES_VISIBLES: readonly Proveedor[] = PROVEEDORES.filter((p) => p !== 'sloth' || EXTRAS)

/** Un modelo de imagen del plan, si lo es (y si está `privado/`). */
export const imagenDelPlan = (id: string | undefined) => EXTRAS?.imagenes.find((x) => x.value === id)
