import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    kDefaultAccessTokenExpirationIn,
    kDefaultRefreshTokenExpirationIn,
    kDefaultSuccessMessage,
    kUserIdStoreKey,
    kUserRoleStoreKey,
    HandleServerError,
    ErrorType,
    kDefaultAccessTokenExpiration,
    kDefaultRefreshTokenExpiration,
    $Types,
    kDefaultQueryPage,
    kDefaultQueryCount,
    kDefaultSearchQuery,
    kDefaultMaxQueryCount,
    $Enums,
    kDefaultAllQueryPage,
    kNotificationTitle,
} from "../../../constants/index.js";
import {
    sendResponse,
    prismaClient,
    parseBoolean,
    getSkippedPrismaValue,
    Prisma,
    parseMoneyAmount,
    parseDateRangeValue,
    parseEnumList,
    toId,
} from "../../../utilites/index.js";
import humps from "humps";
import { isAfter, isBefore } from "date-fns";

const MeetingIDRoute = express.Router();

type ErrorTypeValue = (typeof ErrorType)[keyof typeof ErrorType];

type AttendanceSelected =
    | Prisma.AttendanceGetPayload<{ select: typeof $Types.attendance }>
    | { errorType: ErrorTypeValue };

type AttendanceResult =
    | AttendanceSelected
    | null
    | { errorType: ErrorTypeValue };

MeetingIDRoute.get(
    "/:meetingId",
    asyncHandler(async (req, res) => {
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

        let { attendance, ...otherData } = meeting;

        let payload = {
            ...otherData,
            attendance: attendance.map((a) => ({
                id: a.id,
                status: a.status,
                joinedAt: a.joinedAt,
                joinCount: a.joinCount,
            })),
        };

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

MeetingIDRoute.post(
    "/:meetingId",
    asyncHandler(async (req, res) => {
        let userId = req.store.get(kUserIdStoreKey);
        let userRole = req.store.get(kUserRoleStoreKey);
        let meetingId = toId(req.params.meetingId);
        let now = new Date();

        if (!meetingId) {
            let { statusCode, message, errorCode } = HandleServerError(
                ErrorType.MeetingIDMissing,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        let transact: AttendanceResult;

        try {
            transact = await prismaClient.$transaction(async (tx) => {
                let meeting = await tx.meetings.findFirst({
                    where: {
                        id: meetingId,
                    },
                    select: { id: true, finializedAt: true, heldAt: true },
                });

                if (!meeting) {
                    return { errorType: ErrorType.MeetingNotFound };
                }

                if (isBefore(now, meeting.heldAt)) {
                    return {
                        errorType: ErrorType.MeetingNotStartedYet,
                    };
                }

                if (meeting.finializedAt !== null) {
                    return {
                        errorType: ErrorType.MeetingAlreadyEnded,
                    };
                }

                let attendance = await tx.attendance.findFirst({
                    where: {
                        userId: userId,
                        meetingId: meetingId,
                    },
                    select: $Types.attendance,
                });

                if (!attendance) {
                    await tx.attendance.create({
                        data: {
                            meetingId: meetingId,
                            userId: userId,
                            status: $Enums.AttendanceStatus.Present,
                            joinedAt: now,
                            joinCount: 1,
                        },
                    });
                } else {
                    await tx.attendance.update({
                        where: {
                            meetingId_userId: {
                                meetingId: meetingId,
                                userId: userId,
                            },
                        },
                        data: {
                            meetingId: meetingId,
                            userId: userId,
                            joinCount: { increment: 1 },
                        },
                    });
                }

                return await tx.attendance.findFirst({
                    where: {
                        meetingId: meetingId,
                        userId: userId,
                    },
                    select: $Types.attendance,
                });
            });
        } catch (err) {
            transact = {
                errorType: ErrorType.MeetingUpdateConflict,
            };
        }

        if (transact && "errorType" in transact) {
            const { statusCode, message, errorCode } = HandleServerError(
                transact.errorType,
            );
            res.status(statusCode).json(
                sendResponse(false, message, undefined, errorCode),
            );
            return;
        }

        res.status(200).json(
            sendResponse(
                true,
                kDefaultSuccessMessage,
                humps.camelizeKeys(transact),
                undefined,
            ),
        );
    }),
);
export default MeetingIDRoute;
