# scorentia.

Gestión de proyectos, contabilidad e impuestos para compositores y productores de música para audiovisual (tráiler, TV, cine y videojuegos). Junta en una sola app lo que antes estaba repartido entre Holded y Trello.

## Qué incluye

**Proyectos**
- Tablero Kanban de proyectos por **etapas generales** (Por hacer → En producción → En revisión → Entregado), más vistas de lista y calendario.
- Cada proyecto (un álbum, un tráiler, una OST…) contiene sus **canciones o cues**, que a su vez tienen su propio tablero.
- **Plantillas de flujo comunes**: defines una vez los estados detallados (Brief recibido, Composición, Mezcla, Cambios solicitados, Enviado al cliente…) y a qué etapa general pertenece cada uno. Al cambiar el estado de un cue, el proyecto se coloca solo en la etapa que corresponde. Se editan en *Ajustes → Flujo de trabajo*.
- Por cada cue: **versiones de audio** (v1, v2, v3… con reproductor y forma de onda, notas y feedback), **briefs en PDF**, stems y referencias, BPM, tonalidad, duración, fee, ISRC/ISWC y actividad.
- Alta rápida de varios cues pegando una lista.

**Finanzas (como Holded)**
- Facturas, rectificativas, presupuestos y proformas con numeración correlativa, PDF bilingüe (es/en), varias divisas con cambio automático (BCE) y las menciones legales según el cliente (UE con inversión del sujeto pasivo, fuera de la UE no sujeta).
- Royalties y otros ingresos (liquidaciones de publishers, SGAE, distribuidoras…).
- Gastos con justificante adjunto, IVA deducible, % de afectación, inversión del sujeto pasivo (compras a la UE y fuera de ella), bienes de inversión con amortización y gastos recurrentes (cuota de autónomos, alquiler, gestoría…).
- Tesorería: cuentas, cobros y pagos, transferencias y previsión de liquidez a 6 meses.
- Contactos con su régimen fiscal automático según el país.

**Impuestos y contabilidad**
- Modelos **303, 130, 111, 115, 349, 347 y 390** calculados con sus casillas (botón para copiar cada importe), estimación de la **renta**, calendario fiscal y registro de “presentado” que apunta el pago en tesorería.
- **Reserva para clientes sin retención** (EE. UU. y demás extranjeros): como no te retienen el IRPF, ese impuesto lo adelantas tú en el 130. La app te dice cuánto apartar en cada factura, en el inicio y en Impuestos. El porcentaje (20 % por defecto) se cambia en *Ajustes → Impuestos*.
- Libros registro de ingresos, gastos y bienes de inversión, libro diario según el PGC, sumas y saldos con mayor por cuenta y pérdidas y ganancias. Todo exportable a CSV (abre bien en Excel en español).

**General**: modo claro, oscuro o automático; búsqueda global con <kbd>⌘K</kbd>; responsive; copias de seguridad en JSON y datos de ejemplo para probar.

> Los cálculos fiscales son orientativos (estimación directa simplificada, criterio de devengo). Revísalos antes de presentar o compártelos con tu gestoría.

---

## Puesta en marcha (gratis)

Necesitas dos servicios con plan gratuito: **Supabase** (base de datos, usuarios y archivos) y **Vercel** (publicación web). Unos 15 minutos.

### 1. Supabase

1. Crea una cuenta en [supabase.com](https://supabase.com) y un proyecto nuevo (región *West EU*, por ejemplo). Guarda la contraseña de la base de datos en un sitio seguro.
2. Ve a **SQL Editor → New query**, pega el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**. Crea las tablas, la seguridad por usuario (RLS) y el almacenamiento privado de archivos. Puedes volver a ejecutarlo sin perder datos.
3. Ve a **Authentication → Users → Add user → Create new user**, escribe tu email y una contraseña y marca *Auto Confirm User*.
4. Como la app es solo para ti, desactiva los registros nuevos: **Authentication → Sign In / Providers → Allow new users to sign up** → desactivado.
5. Copia la URL y la clave pública: **Project Settings → API** → *Project URL* y la clave *anon public*.

### 2. Vercel

1. Entra en [vercel.com](https://vercel.com) con tu cuenta de GitHub y pulsa **Add New → Project**.
2. Importa el repositorio `scorentia`. Vercel detecta Vite automáticamente.
3. En **Environment Variables** añade:
   - `VITE_SUPABASE_URL` → la *Project URL*
   - `VITE_SUPABASE_ANON_KEY` → la clave *anon public*
4. Pulsa **Deploy**. Tu app quedará en `https://scorentia.vercel.app` (o el nombre libre que te asigne Vercel; puedes cambiarlo en *Settings → Domains*).

Cada vez que se suba un cambio al repositorio, Vercel vuelve a publicar la app solo.

### 3. Primeros pasos en la app

1. Inicia sesión con el usuario que creaste.
2. *Ajustes → Perfil fiscal*: tu NIF, dirección, IBAN y logo (salen en las facturas).
3. *Ajustes → Impuestos*: retención del 15 % o del 7 % (si estás en tus primeros años de alta) y el porcentaje de reserva para clientes extranjeros.
4. *Ajustes → Flujo de trabajo*: ajusta las etapas y los estados de tus plantillas.
5. *Tesorería*: añade tu cuenta bancaria con el saldo inicial.
6. ¿Quieres verlo todo con datos antes de empezar? *Ajustes → Datos y cuenta → Cargar datos de ejemplo* (y luego *Borrar todos los datos*).

---

## Límites del plan gratuito

| Servicio | Límite | En la práctica |
|---|---|---|
| Supabase · base de datos | 500 MB | Años de facturas y proyectos |
| Supabase · archivos | 1 GB en total, 50 MB por archivo | Sube las versiones de trabajo en **MP3 (320 kbps)** y guarda los WAV finales y los stems pesados en tu disco o Drive. En *Archivos* ves el espacio usado. |
| Supabase · inactividad | El proyecto se pausa tras 7 días sin uso | Se reactiva desde el panel de Supabase con un clic (no se pierde nada). Usándola cada semana no ocurre. |
| Vercel · Hobby | Uso personal sin coste | Sobrado para una persona |

Si algún día necesitas más espacio para audio, el plan Pro de Supabase cuesta 25 $/mes (100 GB).

---

## Desarrollo local

Requisitos: Node 20 o superior.

```bash
npm install
```

```bash
npm run dev
```

Sin variables de entorno, la app arranca en **modo local**: los datos se guardan solo en ese navegador (IndexedDB). Para conectarla a Supabase copia `.env.example` como `.env.local` y rellénalo.

```bash
npm test
```

```bash
npm run build
```

### Estructura

```
src/
  lib/          lógica: tipos, cálculo fiscal (tax.ts), contabilidad PGC (accounting.ts), proyectos, ventas
  lib/db/       acceso a datos: Supabase o local (IndexedDB) con la misma interfaz
  hooks/        datos con TanStack Query, tema, sesión, periodo
  components/   UI base, Kanban, archivos y audio, formularios, PDF de facturas, gráficos
  pages/        una página por sección
supabase/       esquema SQL con seguridad por usuario
```

Tecnologías: React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Supabase, dnd-kit, Radix UI, React-PDF.
