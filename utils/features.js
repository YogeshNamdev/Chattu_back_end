import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { v4 as uuid } from "uuid";
import { v2 as cloudinary } from "cloudinary";
import { getBase64, getSockets } from "../lib/helper.js";

const getFileExtension = (filename = "") => {
  const dotIndex = filename.lastIndexOf(".");
  return dotIndex === -1 ? "" : filename.slice(dotIndex).toLowerCase();
};

const IMAGE_EXTENSIONS = new Set([
  ".bmp",
  ".gif",
  ".jpeg",
  ".jpg",
  ".png",
  ".svg",
  ".tif",
  ".tiff",
  ".webp",
]);

const AUDIO_EXTENSIONS = new Set([".aac", ".m4a", ".mp3", ".ogg", ".wav"]);

const VIDEO_EXTENSIONS = new Set([
  ".avi",
  ".mkv",
  ".mov",
  ".mp4",
  ".ogg",
  ".webm",
]);

const getCloudinaryResourceType = (mimetype = "", extension = "") => {
  if (mimetype.startsWith("image/")) return "image";
  if (mimetype.startsWith("video/")) return "video";
  if (mimetype.startsWith("audio/")) return "video";
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension))
    return "video";

  return "raw";
};

const getAttachmentType = (mimetype = "", extension = "") => {
  if (mimetype.startsWith("image/")) return "image";
  if (mimetype.startsWith("video/")) return "video";
  if (mimetype.startsWith("audio/")) return "audio";
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (AUDIO_EXTENSIONS.has(extension)) return "audio";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";

  if (extension === ".pdf") return "pdf";
  if (extension === ".csv") return "csv";
  if (extension === ".ods") return "ods";
  if (extension === ".doc" || extension === ".docx") return "word";
  if (extension === ".xls" || extension === ".xlsx") return "excel";

  return "file";
};

const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const SESSION_EXPIRES_IN = "2h";

const cookieOptions = {
  maxAge: SESSION_MAX_AGE_MS,
  sameSite: "none",
  httpOnly: true,
  secure: true,
};

const connectDB = (uri, dbName) => {
  mongoose
    .connect(uri, { dbName })
    .then((data) =>
      console.log(`Connected to DB: ${data.connection.host}/${dbName}`)
    )
    .catch((err) => {
      throw err;
    });
};

const sendToken = (res, user, code, message) => {
  const token = jwt.sign({ _id: user._id }, process.env.JWT_SECRET, {
    expiresIn: SESSION_EXPIRES_IN,
  });

  return res.status(code).cookie("chattu-token", token, cookieOptions).json({
    success: true,
    user,
    message,
  });
};

const emitEvent = (req, event, users, data) => {
  const io = req.app.get("io");
  const usersSocket = getSockets(users);
  io.to(usersSocket).emit(event, data);
};

const uploadFilesToCloudinary = async (files = []) => {
  const uploadPromises = files.map((file) => {
    return new Promise((resolve, reject) => {
      const extension = getFileExtension(file.originalname);
      const resourceType = getCloudinaryResourceType(file.mimetype, extension);
      const publicId = `${uuid()}${resourceType === "raw" ? extension : ""}`;

      cloudinary.uploader.upload(
        getBase64(file),
        {
          resource_type: resourceType,
          public_id: publicId,
          filename_override: file.originalname,
          use_filename: false,
        },
        (error, result) => {
          if (error) return reject(error);
          resolve({ result, file, resourceType, extension });
        }
      );
    });
  });

  try {
    const results = await Promise.all(uploadPromises);

    const formattedResults = results.map(({ result, file, resourceType, extension }) => ({
      public_id: result.public_id,
      url: result.secure_url,
      original_name: file.originalname,
      extension,
      mimetype: file.mimetype,
      bytes: file.size,
      resource_type: resourceType,
      file_type: getAttachmentType(file.mimetype, extension),
    }));
    return formattedResults;
  } catch (err) {
    throw new Error("Error uploading files to cloudinary", err);
  }
};

const deletFilesFromCloudinary = async (attachments = []) => {
  if (!attachments?.length) return;

  await Promise.all(
    attachments.map((attachment) => {
      const publicId =
        typeof attachment === "string" ? attachment : attachment.public_id;
      const resourceType =
        typeof attachment === "string" ? "image" : attachment.resource_type || "image";

      if (!publicId) return Promise.resolve(null);

      return cloudinary.uploader
        .destroy(publicId, { resource_type: resourceType })
        .catch(() => null);
    })
  );
};

export {
  connectDB,
  sendToken,
  cookieOptions,
  emitEvent,
  deletFilesFromCloudinary,
  uploadFilesToCloudinary,
  SESSION_EXPIRES_IN,
};
