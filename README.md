# scorentia.

Gestión de proyectos, contabilidad e impuestos para compositores y productores de música para audiovisual (tráiler, TV, cine y videojuegos). Junta en una sola app lo que antes estaba repartido entre Holded y Trello.

## Qué incluye

**Proyectos**
- **Galería de proyectos** con su portada (o una generada con el color del publisher), etiquetas de color y avance de canciones. Arriba eliges el **año** y marcas las **etapas** que quieres ver (Por hacer → En producción → En revisión → Entregado; por defecto, Por hacer). También hay vista de lista y calendario.
- Cada proyecto (un álbum, un tráiler, una OST…) contiene sus **canciones o cues**, que a su vez tienen su propio tablero. El tablero se ve **en galería** (sin desplazarse en horizontal): los estados van numerados y unidos con flechas de izquierda a derecha, y cuando ocupan varias filas aparece arriba el orden de los pasos.
- **Plantillas de flujo comunes**: defines una vez los estados detallados (Brief recibido, Composición, Mezcla, Cambios solicitados, Enviado al cliente…) y a qué etapa general pertenece cada uno. Al cambiar el estado de un cue, el proyecto se coloca solo en la etapa que corresponde. Se editan en *Ajustes → Flujo de trabajo*.
- Por cada cue: **versiones de audio** (v1, v2, v3… con reproductor y forma de onda, notas y feedback), **briefs en PDF**, referencias y partituras, BPM, tonalidad, duración, fee, ISRC/ISWC y actividad.
- **Stems por enlace**: los stems no se suben a la app. En cada canción pegas el enlace a su carpeta de Dropbox, Drive o WeTransfer y lo abres o copias desde la ficha, la tarjeta del tablero o la lista.
- **Fecha de entrega real**: en cada canción o cue se apunta el día en que la entregaste. Se pone sola al pasarla a revisión o a entregado, y puedes cambiarla. La fecha límite es la del proyecto, y la ficha la muestra como referencia. En el inicio, *Próximas entregas* muestra las fechas límite de los proyectos con cuántas canciones llevas entregadas, y el calendario muestra lo entregado cada día.
- **Contratos**: marca cada álbum o proyecto (y, si hace falta, cada canción por separado) como *pendiente de firma* o *firmado*, con fecha, con quién y el PDF. Se ve en la cabecera del proyecto, en la galería y en el tablero, y en *Proyectos* puedes filtrar por contrato.
- **Placements**: en cada canción apuntas dónde ha sonado (TV, internet, cine, tráiler, publicidad, videojuego, radio…) con la producción, la cadena, la fecha, el territorio y el enlace. Es independiente del estado de la canción, así que se combina con cualquiera. Aparece en el tablero, en la galería y en la vista *Proyectos → Placements*, con todos juntos y filtro por medio.
- **Ingresos por canción y álbum**: cada línea de una factura o liquidación se puede asignar a una canción o a un proyecto (útil para repartir una liquidación de royalties entre varios álbumes). Si no, cuenta el proyecto de la factura, o la canción del placement al que la vincules. En *Finanzas* de cada proyecto ves lo que ha generado cada canción, separado en licencias y royalties.
- Pestaña **Escucha** en cada proyecto: los enlaces del álbum cuando sale, separados en *plataformas* (Spotify, Apple Music, YouTube, SoundCloud y Deezer se escuchan ahí mismo) y *para la industria* (catálogo del publisher, Disco, enlaces privados).
- Alta rápida de varios cues pegando una lista.
- **Feedback por puntos**: pegas lo que te manda el publisher y se parte en puntos que vas marcando como hechos (lo tachado con `~~ ~~` entra ya hecho).
- Pestaña **Brief** en cada proyecto con el texto del brief, la portada del álbum y el documento original.
- **Importar de Trello** (*Proyectos → Importar de Trello*, con el JSON exportado del tablero): cada lista es un proyecto, la tarjeta «Brief» da la descripción, la entrega y la tarifa, y el resto de tarjetas son las canciones con su estado (etiquetas) y su feedback (comentarios). Las listas y tarjetas archivadas y los adjuntos no se importan. Reimportar el mismo tablero no duplica nada.

**Finanzas (como Holded)**
- Facturas, rectificativas, presupuestos y proformas, varias divisas con cambio automático (BCE) y las menciones legales según el cliente (UE con inversión del sujeto pasivo, fuera de la UE no sujeta).
- **Cambio de divisa oficial o manual**: en cada factura en otra moneda eliges *Oficial (BCE)* o *Manual*. En manual escribes los euros que te llegaron de verdad (por ejemplo, lo que te dio PayPal o Wise al pasarlo al banco) y quién aplicó el cambio. La app calcula el tipo resultante y lo compara con el oficial. Ingresos, impuestos e informes usan esos euros, y el PDF sigue en la moneda de la factura. En la lista de ingresos ves el importe en su moneda con los euros debajo. Al **registrar el cobro** con otro importe en euros, la casilla *Usar este cambio en la factura* lo aplica a la factura directamente.
- **Conversión en las observaciones del PDF**, con el mismo texto que ponía Holded: *Cantidad en €(EUR) según conversión oficial del BDE (Banco de España): X€* si el cambio es oficial, *…final recibida en cuenta bancaria tras conversión monetaria de PayPal: X€* (o Wise, Revolut…) si lo aplicó una plataforma, y *…final recibida en cuenta bancaria: X€* si escribiste lo que llegó al banco. Sale en inglés si la factura está en inglés. La casilla *Poner la conversión en las observaciones del PDF* del bloque de cambio la quita en una factura concreta; viene desmarcada cuando el cambio es *Aproximado* o del *Libro de la gestoría*.
- **Enviar la factura por correo** (con Gmail conectado): botón *Enviar* en la factura, con el PDF adjunto, el asunto y el saludo en el idioma del cliente. Queda anotado cuándo se envió.
- **Los royalties también son facturas**: en *Ingresos y facturas* está todo junto y se filtra por categoría (royalties editoriales, derechos de autor, streaming…). Cada factura puede llevar los datos de la liquidación (periodo, tipo de derecho, obras, territorio) y sus adjuntos.
- **Número de factura por pagador**: escribes el número que quieras al crear o editar una factura. Si lo dejas vacío, la app sugiere el siguiente siguiendo la pauta de ese cliente: iniciales + año + T + trimestre + correlativo (S26T3002). Avisa si el número ya existe.
- **PDF con el formato de Holded**, en español o inglés, con tu logo, observaciones, IBAN opcional y pie con número, total, vencimiento y página. La *Nota interna* de cada factura no sale en el PDF.
- **PDFs para la gestoría**: botón *PDFs* en *Ingresos y facturas* (o selecciona varias facturas): descarga todas las del periodo filtrado en un zip, cada una como «S26T3002 - Cliente.pdf».
- **Clientes de EE. UU. (W-8BEN / 1042-S)**: en la ficha del cliente indicas cuándo firmaste el W-8BEN y la app te dice hasta cuándo vale (también sale en el calendario). Cada año apuntas el 1042-S (casillas 2 y 7a) y se compara con lo facturado y lo retenido que tienes anotado; si el 1042-S trae una retención que no has anotado, te avisa. Si hay retención, se anota en la factura y se descuenta en la renta como doble imposición internacional.
- **Escanear facturas de gasto** (gratis, con Gemini): en *Gastos → Escanear facturas* subes varios PDF o fotos a la vez y la IA rellena proveedor, fecha, número, base, IVA, retención, divisa, categoría y régimen (nacional, UE con IVA 0 %, fuera de la UE). El concepto es el nombre del archivo. Nada se guarda hasta que lo apruebas: revisas y corriges cada una, y al pulsar *Crear* se crea el gasto con la factura adjunta, el proveedor nuevo en Contactos si no existía y el pago si ya está pagada. Avisa de facturas repetidas, de importes que no cuadran y de compras que pueden ser bien de inversión. Ver *Escanear facturas* más abajo.
- **Filtro por meses**: en *Ingresos y facturas* y en *Gastos* el selector de periodo tiene el año, los trimestres y los meses, con flechas para pasar al anterior o al siguiente. El periodo elegido se comparte entre las dos páginas.
- Gastos con justificante adjunto, IVA deducible, % de afectación, inversión del sujeto pasivo (compras a la UE y fuera de ella), bienes de inversión con amortización y gastos recurrentes (cuota de autónomos, alquiler, gestoría…).
- **Operador intracomunitario (ROI)**: las facturas de proveedores de la UE que llegan con IVA 0 % se marcan como *bien* o *servicio*; la app calcula el IVA de la autoliquidación (casillas 10/11 y 28–31 o 36–39 del 303) y las lleva al 349 con su clave (A para bienes, I para servicios). Tu NIF-IVA (ES…) sale en las facturas a clientes de la UE.
- Tesorería: cuentas, cobros y pagos, transferencias y previsión de liquidez a 6 meses.
- Contactos con su régimen fiscal automático según el país.

**Impuestos y contabilidad**
- Modelos **303, 130, 111, 115, 349, 347 y 390** calculados con sus casillas (botón para copiar cada importe), estimación de la **renta**, calendario fiscal y registro de “presentado” que apunta el pago en tesorería.
- **Reserva para clientes sin retención** (EE. UU. y demás extranjeros): como no te retienen el IRPF, ese impuesto lo adelantas tú en el 130. La app te dice cuánto apartar en cada factura, en el inicio y en Impuestos. El porcentaje (20 % por defecto) se cambia en *Ajustes → Impuestos*.
- **IVA a compensar entre años**: si el 4T del 303 sale a tu favor, al marcarlo como presentado eliges *compensar* (pasa al 1T del año siguiente) o *devolución*.
- **303 al detalle**: las devoluciones de compras y los abonos de proveedores van a las casillas 40/41 (rectificación de deducciones); un gasto solo cuenta como bien de inversión en el 303 si su base llega a 3.005,06 €. Si una factura te llega tarde, en el gasto eliges *Declarar el IVA en el 303 del…* otro trimestre (hay 4 años de plazo).
- **IVA sin deducir**: si en un trimestre ya presentado tus gastos tienen más IVA deducible del que se dedujo (por ejemplo, porque a la gestoría le faltó una factura), Impuestos te lo avisa con la diferencia y los gastos que encajan, y con un botón los pasas al trimestre actual.
- **130 trimestre a trimestre**: tabla con los acumulados de cada trimestre del año (ingresos, gastos, 5 % de difícil justificación con su tope de 2.000 €, pagos anteriores y retenciones) para ver de dónde sale cada importe.
- **Renta con la escala de tu comunidad** (Madrid, Cataluña, Andalucía, Comunidad Valenciana o una escala propia), mínimo personal y por hijos, rendimientos del trabajo (nóminas), plan de pensiones y retenciones ya pagadas.
- **Previsión**: lo que te queda por pagar este año (130, 303, cuota de autónomos), lo que llevas devengado hoy, cuánto apartar cada mes, la renta prevista del año en curso y la **regularización de la cuota de autónomos** por tramos de rendimientos reales, con la base que te conviene elegir y cuándo puedes cambiarla. Incluye recomendaciones para pagar menos de forma legal.
- **Nóminas**: si además trabajas por cuenta ajena, registras cada nómina o el certificado de retenciones. Se suma a la renta y, si quieres, apunta el cobro en tesorería.
- **Asesor IA** (opcional y gratuito, con Gemini): analiza un resumen anónimo de tu situación junto con los titulares del BOE del día y te dice qué te conviene hacer. Ver más abajo.
- Libros registro de ingresos, gastos y bienes de inversión, libro diario según el PGC, sumas y saldos con mayor por cuenta y pérdidas y ganancias. Todo exportable a CSV (abre bien en Excel en español).
- **Cuenta contable** en cada factura y gasto: por defecto la de su categoría (705 *Prestaciones de servicios* en las facturas, 6xx en los gastos y 2xx en los bienes de inversión) y puedes elegir otra (700, 751, 759, 769…). Se usa en el libro diario y sale en el libro de ingresos y su CSV. La *cuenta bancaria* es otra cosa: se elige al registrar el cobro.

**Correo (Gmail)**
- Tu Gmail dentro de la app (*Correo*), con el aspecto de Gmail: barra superior con búsqueda y búsqueda avanzada, menú lateral plegable (Recibidos, Destacados, Enviados, Borradores, Importantes, Todos, Spam, Papelera y tus etiquetas con su color), pestañas Principal, Promociones, Social y Notificaciones, y la lista con casillas, estrellas, etiquetas y acciones al pasar el ratón. Paginación de 50 en 50 y acciones en bloque (archivar, spam, papelera, leído/no leído, etiquetar).
- Conversaciones completas con los mensajes antiguos plegados, detalles del remitente, texto citado oculto (•••) y adjuntos en miniatura. Responder, responder a todos y reenviar.
- **Ventana de redactar** flotante abajo a la derecha, como en Gmail: se minimiza, se maximiza y puedes seguir usando el correo mientras escribes. Destinatarios con sugerencias de tus contactos, Cc/Cco, adjuntos arrastrando archivos, firma y <kbd>Ctrl</kbd>+<kbd>Intro</kbd> para enviar.
- **Atajos de teclado** de Gmail: <kbd>c</kbd> redactar, <kbd>/</kbd> buscar, <kbd>j</kbd>/<kbd>k</kbd> siguiente y anterior, <kbd>e</kbd> archivar, <kbd>#</kbd> papelera, <kbd>r</kbd>/<kbd>a</kbd>/<kbd>f</kbd> responder, a todos y reenviar, <kbd>?</kbd> para verlos todos.
- En el móvil: lista con avatares (tócalo para seleccionar), botón *Redactar* flotante, menú lateral deslizable y redacción a pantalla completa. Modo claro y oscuro. Tipografías Roboto y Google Sans Flex incluidas en la app (licencia OFL).
- Los correos se ven aislados (sin scripts) y las imágenes en línea se cargan dentro del mensaje.
- **Conectado con el resto de la app**: los remitentes que son contactos tuyos enlazan a su ficha, y cada ficha de contacto muestra sus últimos correos con un botón para escribirle. Un adjunto se puede guardar en la ficha del contacto o convertir en un **gasto** o un **ingreso** (con el archivo, el concepto y la fecha ya puestos).
- Requiere un acceso gratuito de Google que se crea una sola vez: ver *Correo de Gmail* más abajo.

**General**: icono de la app (también para la pantalla de inicio del móvil) con la nueva paleta; diseño con el sistema D3 Motion (superficies neutras, tipografía Plus Jakarta Sans con cifras tabulares, animaciones con muelle que respetan *reducir movimiento*); ocupa todo el ancho disponible en el ordenador; modo claro, oscuro o automático; búsqueda global con <kbd>⌘K</kbd>; responsive; copias de seguridad en JSON y datos de ejemplo para probar.

> Los cálculos fiscales son orientativos (estimación directa simplificada, criterio de devengo). Revísalos antes de presentar o compártelos con tu gestoría.

---

## Puesta en marcha (gratis)

Necesitas dos servicios con plan gratuito: **Supabase** (base de datos, usuarios y archivos) y **Vercel** (publicación web). Unos 15 minutos.

### 1. Supabase

1. Crea una cuenta en [supabase.com](https://supabase.com) y un proyecto nuevo (región *West EU*, por ejemplo). Guarda la contraseña de la base de datos en un sitio seguro.
2. Ve a **SQL Editor → New query**, pega el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**. Crea las tablas, los permisos, la seguridad por usuario (RLS) y el almacenamiento privado de archivos. Puedes volver a ejecutarlo sin perder datos: **hazlo cada vez que una actualización de la app lo pida** (añade tablas y columnas nuevas). Si la app detecta que falta, te lo dice con un aviso arriba.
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
2. *Ajustes → Perfil fiscal*: tu NIF, dirección, email, teléfono, IBAN y logo (salen en las facturas).
3. *Ajustes → Impuestos*: fecha de alta como autónomo, retención (7 % el año de alta y los dos siguientes, luego 15 %), comunidad autónoma, hijos, si estás en el ROI, tu cuota de autónomos (base, cuota mensual y fin de la tarifa plana) y el porcentaje de reserva para clientes extranjeros. Con esto la previsión y la renta salen ajustadas a tu caso.
4. *Ajustes → Flujo de trabajo*: ajusta las etapas y los estados de tus plantillas.
5. *Tesorería*: añade tu cuenta bancaria con el saldo inicial.
6. ¿Quieres verlo todo con datos antes de empezar? *Ajustes → Datos y cuenta → Cargar datos de ejemplo* (y luego *Borrar todos los datos*).

---

## Asesor IA (opcional, gratis)

La sección *Asesor IA* usa **Gemini** de Google con su capa gratuita. Sin la clave, el resto de la app funciona igual (la *Previsión* ya trae recomendaciones calculadas sin IA).

1. Entra en [Google AI Studio](https://aistudio.google.com/apikey) con tu cuenta de Google y pulsa **Create API key**. No hace falta tarjeta.
2. En la app, *Asesor IA*: pega la clave y pulsa **Guardar y activar**. Se guarda en tu base de datos (solo la ves tú) y no sale en las copias de seguridad.
   - Alternativa: en Vercel, **Settings → Environment Variables** (gratis en el plan Hobby; no confundir con *Environments*, que es de pago), añade `GEMINI_API_KEY` y vuelve a publicar. Si existe, tiene prioridad sobre la clave guardada en la app.
3. Opcional, solo en Vercel: `GEMINI_MODEL` para fijar un modelo concreto (por ejemplo `gemini-flash-latest`, que siempre apunta al flash vigente). Si no lo pones, la app elige sola el modelo *flash* disponible más reciente.

Qué se envía: un **resumen anónimo y agregado** (totales por trimestre y categoría, sin nombres de clientes, NIF, IBAN ni direcciones). Puedes ver exactamente qué se manda en *Asesor IA → Ver los datos que se envían*, también antes de activarlo. Ten en cuenta que en la capa gratuita Google puede usar lo que le envías para mejorar sus productos.

Novedades fiscales: la función del servidor lee el **sumario del BOE** de los últimos días (datos abiertos del BOE), filtra lo que afecta a autónomos, IRPF, IVA, Seguridad Social y propiedad intelectual y se lo pasa a la IA. Si Google lo permite en tu cuenta, además busca en internet y cita las fuentes.

La IA orienta, no sustituye a tu gestoría: contrasta con ella cualquier decisión.

### Escanear facturas

Usa la **misma clave de Gemini** que el asesor (si no la has puesto, la pide al escanear la primera factura).

- Con la clave guardada en la app, **tu navegador envía la factura directamente a Google**, sin pasar por Vercel: no hay límite de 60 s y admite archivos de hasta 14 MB. Si la clave solo está en Vercel (`GEMINI_API_KEY`), va por la función `/api/scan`, con un máximo de 3 MB y 60 s.
- Pide a Gemini que piense lo mínimo (leer una factura no necesita razonar), así que cada una tarda unos segundos; mientras lee, ves los segundos que lleva.
- **Cuando Gemini va saturado** (pasa a menudo: Google se queda sin responder o contesta «overloaded»), la app no se queda esperando. Si el modelo Flash no ha contestado en 12 s, lanza a la vez el Flash-Lite (otro modelo, más rápido) y se queda con la primera respuesta. Si uno falla al momento, pasa al siguiente sin esperar. Si aun así no sale, espera y lo reintenta sola (a los 8 s y a los 25 s, con cuenta atrás) antes de darte el error. Si varias fallan, *Reintentar las que han fallado* las vuelve a poner en cola. Al pasar el ratón por el error ves qué respondió cada modelo.
- Las fotos grandes se reducen solas antes de enviarlas. Si una pesa más del límite, ábrela con *Nuevo gasto* y adjúntala a mano.
- Las lee de una en una para no pasar el límite por minuto de la capa gratuita; si Google pide esperar, la app espera 30 s y lo reintenta. Si se acaba la cuota diaria de un modelo, deja de usarlo hasta el día siguiente y sigue con los demás.
- Qué se envía: **la factura completa** (con tu nombre y tu NIF, que figuran en ella) y la lista de tus categorías de gasto. Con una clave **gratuita**, Google puede usar lo que le envías para mejorar sus productos; con una clave **de pago**, no (ver abajo).
- Si el proveedor ya está en Contactos lo reconoce por el NIF o el nombre, y repite la categoría que usaste con él la última vez.
- Revisa siempre lo que propone antes de aprobarlo: es una ayuda para no teclear, no una contabilidad automática. *Revisar en detalle* abre el formulario completo del gasto con la factura ya adjunta.

#### Si tienes Google AI Pro: clave de pago con tus créditos

La suscripción Google AI Pro no sirve tal cual en la API (la clave es aparte), pero incluye **10 $ al mes de créditos para la API de Gemini**. Con ellos puedes convertir tu clave en *de pago* sin gastar dinero en la práctica (leer una factura cuesta menos de un céntimo). A cambio, Google **no usa tus facturas** para mejorar sus productos y los límites por minuto son mucho más altos.

1. Entra en [Google AI Studio](https://aistudio.google.com) con la cuenta personal @gmail.com de la suscripción (las de Workspace y los familiares no tienen derecho).
2. En el menú, **Claim monthly credits**: elige el proyecto y la clave, configura la facturación de Google Cloud y pulsa **Redeem and Continue**.
3. Google pide un prepago mínimo de 5 $ antes de aplicar los créditos. Ese saldo no se gasta mientras tengas créditos. Cada mes llegan 10 $ nuevos, que caducan a los 12 meses.
4. La clave sigue siendo la misma: no hace falta cambiar nada en la app.

ChatGPT Plus y Claude Pro no incluyen acceso a sus API (se pagan aparte), así que no aportan nada aquí.

---

## Correo de Gmail (opcional, gratis)

Google exige que cada app tenga su propio acceso a Gmail. Se crea una vez, en unos 10 minutos, y no cuesta nada. Los mismos pasos están en la app (*Correo* o *Ajustes → Correo*) con la dirección de redirección lista para copiar.

1. Entra en [Google Cloud](https://console.cloud.google.com/projectcreate) con tu cuenta de Gmail y crea un proyecto (por ejemplo, «scorentia»).
2. Activa la [API de Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com) en ese proyecto.
3. En [Google Auth Platform](https://console.cloud.google.com/auth/overview) → *Empezar*: nombre de la app, tu correo de asistencia y público **Externo**. En *Público*, añade tu Gmail como **usuario de prueba**.
4. En [Clientes](https://console.cloud.google.com/auth/clients) → *Crear cliente* → **Aplicación web**. En *URIs de redirección autorizados* pon `https://<tu-dominio>/api/google` (por ejemplo `https://scorentia.vercel.app/api/google`).
5. En Vercel → **Settings → Environment Variables**, añade `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` con los valores del cliente y vuelve a publicar (*Deployments → Redeploy*).
6. En la app, pulsa **Conectar Gmail**. Google avisa de que la app no está verificada. Como es la tuya, pulsa *Continuar* y deja marcada la casilla de Gmail.

**Para no tener que reconectar cada semana**: mientras la app de Google esté *en pruebas*, Google caduca el permiso a los 7 días. En *Google Auth Platform → Público* pulsa **Publicar app**. No hace falta pasar la verificación para usarla tú: solo seguirá saliendo el aviso de app no verificada al conectar.

Cómo funciona: el permiso de Google (*refresh token*) se guarda cifrado en una cookie de tu navegador, a la que solo accede la función `api/google` del servidor. Los correos no pasan por Supabase ni por el servidor: el navegador los lee directamente de Gmail con un permiso que caduca en una hora. Opcionales en Vercel: `GOOGLE_COOKIE_SECRET` (clave propia para cifrar la cookie; si no, se deriva del secreto del cliente) y `GOOGLE_REDIRECT_URI` (si usas otro dominio). Sin Vercel (modo local con `npm run dev`) también funciona si pones esas variables en `.env.local` y añades `http://localhost:5173/api/google` como URI de redirección.

---

## Problemas frecuentes

**«permission denied for table …» al guardar o cargar.** Supabase ya no da permisos automáticos a las tablas nuevas. Vuelve a ejecutar [`supabase/schema.sql`](supabase/schema.sql) completo en *SQL Editor* (no borra nada) y recarga la app.

**«Could not find the … column» o «relation … does not exist».** La base de datos es de una versión anterior. La solución es la misma: vuelve a ejecutar `schema.sql`.

**Gmail pide volver a conectar.** Suele pasar a los 7 días si la app de Google sigue *en pruebas*: publícala (ver *Correo de Gmail*). También ocurre si cambias `GOOGLE_CLIENT_SECRET` o retiras el acceso en tu cuenta de Google.

**Al conectar Gmail sale «redirect_uri_mismatch».** La dirección del paso 4 tiene que coincidir exactamente con la de la app, incluido `https://` y sin barra final.

**El asesor dice que falta la clave.** Pégala en *Asesor IA → Clave de Gemini*. Si la pusiste en Vercel, vuelve a publicar: las variables nuevas no se aplican a lo ya publicado.

**Escanear facturas tarda o da error del servidor.** Guarda tu clave de Gemini en la app (*Asesor IA → Clave de Gemini*, o en el propio escáner): así las facturas se leen directamente desde el navegador, sin el límite de 60 s de Vercel.

**«Gemini está saturado» o «no ha respondido» tras 3 intentos.** Es Google, no la app: sus modelos van a rachas. Espera unos minutos y pulsa *Reintentar*; las demás facturas siguen leyéndose mientras tanto.

---

## Límites del plan gratuito

| Servicio | Límite | En la práctica |
|---|---|---|
| Supabase · base de datos | 500 MB | Años de facturas y proyectos |
| Supabase · archivos | 1 GB en total, 50 MB por archivo | Sube las versiones de trabajo en **MP3 (320 kbps)** y guarda los WAV finales en tu disco o Drive. Los stems van por enlace (Dropbox, Drive…) y no ocupan espacio. En *Archivos* ves el espacio usado. |
| Supabase · inactividad | El proyecto se pausa tras 7 días sin uso | Se reactiva desde el panel de Supabase con un clic (no se pierde nada). Usándola cada semana no ocurre. |
| Vercel · Hobby | Uso personal sin coste | Sobrado para una persona |
| Gmail API | Gratis, con un límite por segundo muy alto | Sin límite práctico para uso personal. Cada correo que envías admite hasta 25 MB de adjuntos |
| Gemini · capa gratuita | Unas pocas consultas por minuto y un tope diario | Más que suficiente para pedir un análisis de vez en cuando y escanear las facturas del mes |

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

`npm run dev` también sirve las funciones de `api/` (el asesor) en `/api/…`, leyendo `GEMINI_API_KEY` de `.env.local`. En modo local, sin Supabase, el asesor exige sesión; para probarlo en tu ordenador añade `ADVISOR_ALLOW_NO_AUTH=1` a `.env.local` (nunca en Vercel).

```bash
npm test
```

```bash
npm run build
```

### Estructura

```
src/
  lib/          lógica: tipos, cálculo fiscal (tax.ts, irpf.ts), cuota de autónomos (reta.ts),
                previsión y recomendaciones (forecast.ts, advice.ts), contabilidad PGC (accounting.ts), proyectos, ventas
  lib/db/       acceso a datos: Supabase o local (IndexedDB) con la misma interfaz
  hooks/        datos con TanStack Query, tema, sesión, periodo
  components/   UI base, Kanban, archivos y audio, formularios, PDF de facturas, gráficos
  pages/        una página por sección
api/            funciones de Vercel (asesor IA: Gemini + BOE; lectura de facturas con Gemini)
supabase/       esquema SQL con permisos y seguridad por usuario
```

Tecnologías: React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Supabase, dnd-kit, Radix UI, React-PDF.
