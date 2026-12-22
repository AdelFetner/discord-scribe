import { Constants, type ChatInputApplicationCommandStructure } from '@projectdysnomia/dysnomia';

export const RECORD_COMMAND = 'grabar';
export const STOP_COMMAND = 'parar';
export const NOTE_COMMAND = 'nota';
export const NOTE_OPTION = 'texto';
export const NOTE_MAX_LENGTH = 1000;
export const ASK_COMMAND = 'preguntar';
export const ASK_OPTION = 'pregunta';

export const COMMANDS: ChatInputApplicationCommandStructure[] = [
  {
    type: Constants.ApplicationCommandTypes.CHAT_INPUT,
    name: RECORD_COMMAND,
    description: 'Graba el canal de voz en el que estás para transcribirlo y resumirlo',
    contexts: [Constants.InteractionContextTypes.GUILD]
  },
  {
    type: Constants.ApplicationCommandTypes.CHAT_INPUT,
    name: STOP_COMMAND,
    description: 'Corta la grabación y genera la transcripción y el resumen',
    contexts: [Constants.InteractionContextTypes.GUILD]
  },
  {
    type: Constants.ApplicationCommandTypes.CHAT_INPUT,
    name: ASK_COMMAND,
    description: 'Preguntale al bot sobre la última reunión grabada',
    contexts: [Constants.InteractionContextTypes.GUILD],
    options: [
      {
        type: Constants.ApplicationCommandOptionTypes.STRING,
        name: ASK_OPTION,
        description: 'Por ejemplo: ¿qué tareas me quedaron?',
        required: true,
        max_length: NOTE_MAX_LENGTH
      }
    ]
  },
  {
    type: Constants.ApplicationCommandTypes.CHAT_INPUT,
    name: NOTE_COMMAND,
    description: 'Agrega una nota (por ejemplo un link) a la grabación en curso',
    contexts: [Constants.InteractionContextTypes.GUILD],
    options: [
      {
        type: Constants.ApplicationCommandOptionTypes.STRING,
        name: NOTE_OPTION,
        description: 'El texto o link que querés que aparezca en la transcripción y el resumen',
        required: true,
        max_length: NOTE_MAX_LENGTH
      }
    ]
  }
];
