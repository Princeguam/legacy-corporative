import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    kDefaultSuccessMessage,
    kUserIdStoreKey,
    kUserRoleStoreKey,
    HandleServerError,
    ErrorType,
    $Types,
    kDefaultQueryPage,
    kDefaultQueryCount,
    kDefaultSearchQuery,
    kDefaultMaxQueryCount,
    $Enums,
    kDefaultAllQueryPage,
} from "../..../../../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    generatJwtToken,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    toId,
    parseDateRangeValue,
    parseEnumList,
    isValidDate,
} from "../../../../utilites/index.js";
import humps from "humps";
import {
    createMeeting,
    deleteMeeting,
    updateMeeting,
    type MeetingPayload,
    type MeetingUpdatePayload,
} from "../../../../utilites/google/meeting.js";
import { addHours } from "date-fns";
import AdminMeetingIDAttendanceRoute from "./attendance/index.js";

const AdminMeetingIDRoute = express.Router();

AdminMeetingIDRoute.get(
    "/:meetingId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let meetingId = toId(req.params.meetingId);

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let meeting = await prismaClient.meetings.findFirst({
            where: {
                id: meetingId,
            },
            select: $Types.meetings,
        });

        if (!meeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let { attendance, ...payload } = meeting;

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(payload),
                undefined,
            ),
        );
    }),
);

AdminMeetingIDRoute.put(
    "/:meetingId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let meetingId = toId(req.params.meetingId);

        let body = req.body ?? {};

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let meeting = await prismaClient.meetings.findFirst({
            where: {
                id: meetingId,
            },
            select: $Types.meetings,
        });

        if (!meeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let start = body.heldAt ? new Date(body.heldAt) : meeting.heldAt;
        let end = addHours(start, 2);
        let payload: MeetingUpdatePayload = {
            title: body.title || meeting.title,
            description: body.description || meeting.description,
            eventId: meeting.googlemeetsId,
            startAt: start.toISOString(),
            endAt: end.toISOString(),
        };

        let updatedMeeting;
        try {
            let refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
            if (!refreshToken) {
                throw new Error("ENV NOT LOADED");
            }

            updatedMeeting = await updateMeeting(refreshToken, payload);

            if (updatedMeeting.status !== "confirmed") {
                throw new Error();
            }
        } catch (err: any) {
            console.error(err);

            const status = err.response?.status ?? err.code;
            const message = err.response?.data?.error?.message ?? err.message;

            if (
                message === "invalid_grant" ||
                err.response?.data?.error === "invalid_grant"
            ) {
                let { statusCode, message, errorCode } = HandleServerError(
                    ErrorType.GoogleAuthDisconnected,
                );
                res.status(statusCode).json(
                    sendResponse(false, message, undefined, errorCode),
                );
                return;
            }
        }

        if (!updatedMeeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.GoogleAuthDisconnected,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let updated = await prismaClient.meetings.update({
            where: {
                id: meetingId,
            },
            data: {
                title: payload.title,
                description: payload.description,
                heldAt: payload.startAt,
            },
            select: $Types.meetings,
        });

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(updated),
                undefined,
            ),
        );
    }),
);

AdminMeetingIDRoute.delete(
    "/:meetingId",
    asyncHandler(async (req: Request, res: Response) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let meetingId = toId(req.params.meetingId);

        let body = req.body ?? {};

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let meeting = await prismaClient.meetings.findFirst({
            where: {
                id: meetingId,
            },
            select: $Types.meetings,
        });

        if (!meeting) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingNotFound,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let meetingWithNoAttendance = await prismaClient.meetings.findFirst({
            where: {
                id: meetingId,
                attendance: {
                    none: {},
                },
            },
            select: $Types.meetings,
        });

        if (!meetingWithNoAttendance) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingDeleteConflict,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let deletedMeeting;
        try {
            let refreshToken = process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
            if (!refreshToken) {
                throw new Error("ENV NOT LOADED");
            }
            deletedMeeting = await deleteMeeting(
                refreshToken,
                meetingWithNoAttendance.googlemeetsId,
            );

            if (!deletedMeeting.status) {
                throw new Error();
            }
        } catch (err: any) {
            console.error(err);
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.GoogleAuthDisconnected,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        if (!deletedMeeting.status) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.GoogleAuthDisconnected,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        await prismaClient.meetings.delete({
            where: {
                id: meetingId,
            },
            select: { id: true },
        });

        res.status(200).json(
            sendResponse(true, kDefaultSuccessMessage, null, undefined),
        );
    }),
);

AdminMeetingIDRoute.use("/", AdminMeetingIDAttendanceRoute);

export default AdminMeetingIDRoute;
