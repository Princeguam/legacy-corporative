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

const MeetingIDRoute = express.Router();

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

// ENDPOINT TO JOIN A MEETING

export default MeetingIDRoute;
