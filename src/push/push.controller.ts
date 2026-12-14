import { BadRequestException, Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../common/admin.guard';
import { comoObjeto, texto, textoObligatorio } from '../common/validacion';
import { SEGMENTOS, Segmento } from '../subscriptions/subscriptions.types';
import { PushService } from './push.service';

/** Acciones del presentador: todas exigen el token de administrador. */
@Controller('api/admin')
@UseGuards(AdminGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Secciones 2 y 5: enviar a todos o a un segmento (android | ios | desktop). */
  @Post('enviar')
  @HttpCode(200)
  enviar(@Body() body: unknown) {
    const datos = comoObjeto(body);
    const titulo = textoObligatorio(datos.titulo, 120, 'titulo');
    const cuerpo = texto(datos.cuerpo, 600);
    const segmento = (datos.segmento ?? 'todos') as Segmento;
    if (!SEGMENTOS.includes(segmento)) throw new BadRequestException('Segmento no válido');
    return this.push.enviarMensaje(titulo, cuerpo, segmento);
  }

  /** Sección 4: encuesta con acciones [Sí] [No]. */
  @Post('encuesta')
  @HttpCode(200)
  encuesta(@Body() body: unknown) {
    const pregunta = texto(comoObjeto(body).pregunta, 120) || '{nombre}, ¿te quedó claro cómo funciona push?';
    return this.push.enviarEncuesta(pregunta);
  }

  /** Para probar antes de empezar: llega a los dispositivos suscritos en ese momento. */
  @Post('prueba')
  @HttpCode(200)
  prueba() {
    return this.push.enviarMensaje('🔔 Notificación de prueba', 'Hola {nombre}, si ves esto push funciona.', 'todos', 'prueba');
  }
}
