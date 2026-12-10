import { LogtailTransport } from "@logtail/winston";
import { Logtail } from "@logtail/node";
import { createLogger, transports, format } from "winston";
import { kLogtailEndpoint, kLogtailKey } from "../constants/strings.js";
import { hostname } from "node:os";
let { combine, timestamp, label, printf, align, colorize } = format;

let logtail = new Logtail(kLogtailKey, { endpoint: kLogtailEndpoint });

export const logger = createLogger({
    level: "info",
    format: combine(
        timestamp({
            format: "YYYY-MM-DD hh:mm:ss.SSS A",
        }),
        align(),
        printf((info) => `[${info.timestamp}] ${info.level}: ${info.message}`),
    ),
    defaultMeta: {
        service: "user-service",
        pid: process.pid,
        hostname,
    },
    transports: [
        new transports.Console({
            format: combine(
                colorize(),
                printf(
                    ({ level, message, timestamp }) =>
                        `[${timestamp}] ${level}: ${message}`,
                ),
            ),
        }),
    ],
});

logger.add(new LogtailTransport(logtail));
