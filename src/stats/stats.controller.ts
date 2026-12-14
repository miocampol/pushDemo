import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { comoObjeto, texto } from '../common/validacion';
import { StatsService } from './stats.service';
import type { Respuesta } from './stats.types';

/** Rutas PÚBLICAS que llaman el Service Worker y la página /encuesta (no el panel). */
@Controller('api')
export class StatsController {
  constructor(private readonly stats: StatsService) {}

  /** PASO 3 · Entrega: el SW confirma "me llegó el mensaje". Nunca debe fallar ruidosamente. */
  @Post('ack')
  @HttpCode(200)
  ack(@Body() body: unknown) {
    const { mid, sid } = comoObjeto(body);
    return { ok: this.stats.registrarAck(texto(mid, 64), texto(sid, 64)) };
  }

  /** PASO 4 · Acción: respuesta Sí/No (botón de la notificación o pantalla /encuesta). */
  @Post('respuesta')
  @HttpCode(200)
  respuesta(@Body() body: unknown) {
    const datos = comoObjeto(body);
    const sid = texto(datos.sid, 64);
    const mid = texto(datos.mid, 64) || undefined;
    const respuesta = datos.respuesta as Respuesta;
    if (!sid) throw new BadRequestException('Falta el identificador del dispositivo');
    if (respuesta !== 'si' && respuesta !== 'no') throw new BadRequestException('La respuesta debe ser "si" o "no"');

    const resultado = this.stats.responder(sid, respuesta, mid);
    if (resultado === 'sin_encuesta') throw new ConflictException('No hay una encuesta activa');
    if (resultado === 'encuesta_anterior') throw new ConflictException('Esa encuesta ya no está activa');
    return { ok: true };
  }

  /** La pantalla /encuesta pregunta cuál es la encuesta vigente para mostrar el texto. */
  @Get('encuesta')
  encuesta() {
    const activa = this.stats.encuestaActiva();
    return activa ? { activa: true, ...activa } : { activa: false };
  }
}
