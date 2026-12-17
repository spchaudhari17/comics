const Users = require("../../models/User");
let validator = require("email-validator");
const jwt = require("jsonwebtoken")
var bcrypt = require('bcryptjs');
var crypto = require("crypto");
let mailer = require("../../../config/mailer");
const MOMENT = require('moment');
const { upload_files } = require("../../../helper/helper");
const { getUserAccess } = require("../../../utils/getUserAccess");


const BASE_URL = process.env.BASE_URL;




const signupWithUsername = async (req, res) => {
  let { firstname = '', lastname = '', password = '', username = '', age = null, grade = '', country = '', userType = '' } = req.body;

  if (username.trim() === '') {
    return res.send({ error: true, status: 201, message: "Username is required." });
  }
  if (password.trim() === '') {
    return res.send({ error: true, status: 201, message: "Password is required." });
  }

  try {
    const isExist = await Users.findOne({ username: username.trim().toLowerCase() });
    if (isExist) {
      return res.send({ error: true, status: 201, message: "Username already taken." });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const userSignup = new Users({
      firstname,
      lastname,
      username: username.trim().toLowerCase(),
      password: passwordHash,
      age,
      grade,
      country,
      userType: "student",
      is_verify: 1  // App flow mein OTP skip
    });

    const savedUser = await userSignup.save();

    // Signup ke baad fresh user data fetch karo (password/otp exclude karke)
    const login_data = await Users.findOne(
      { _id: savedUser._id },
      { password: 0, otp: 0, login_location: 0 }
    );

    // JWT me pura login_data daalo (web jaisa)
    const token = jwt.sign({ login_data }, process.env.JWTKEY, {
      algorithm: "HS256",
      expiresIn: '180d',
    });

    login_data._doc.token = token;

    return res.send({
      error: false,
      status: 200,
      message: "Signup successful (username based).",
      data: login_data
    });

  } catch (e) {
    return res.send({ error: true, status: 500, message: "Something went wrong", details: e.message });
  }
};



const loginWithUsername = async (req, res) => {
  try {
    let { username = '', password = '' } = req.body;

    if (username.trim() === '') {
      return res.send({ error: true, status: 201, message: "Username is required." });
    }
    if (password === '') {
      return res.send({ error: true, status: 201, message: "Password is required." });
    }

    const user = await Users.findOne({ username: username.trim().toLowerCase() });
    if (!user) {
      return res.send({ error: true, status: 201, message: "Invalid username or password." });
    }

    const isPasswordMatched = bcrypt.compareSync(password, user.password);
    if (!isPasswordMatched) {
      return res.send({ error: true, status: 201, message: "Invalid username or password." });
    }

    // ✅ Web jaisa hi login_data banao (password/otp ko exclude karke)
    const login_data = await Users.findOne(
      { _id: user._id },
      { password: 0, otp: 0, login_location: 0 }
    );

    // ✅ JWT me pura login_data daalo
    const token = jwt.sign({ login_data }, process.env.JWTKEY, {
      algorithm: "HS256",
      expiresIn: '180d',
    });

    login_data._doc.token = token;

    return res.send({
      error: false,
      status: 200,
      message: "Login successful (username based).",
      data: login_data
    });

  } catch (e) {
    return res.send({ error: true, status: 500, message: "Something went wrong", details: e.message });
  }
};

// --------------

const XLSX = require("xlsx");
const { default: mongoose } = require("mongoose");

const generateRandomPassword = () => {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 8 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
};

// old sahi hai single students add k liye
// const bulkRegister = async (req, res) => {
//   try {
//     const teacherId = req.user?.login_data?._id;
//     if (!teacherId)
//       return res.status(403).send({ error: true, message: "Unauthorized" });

//     /* ===============================
//        🔐 SUBSCRIPTION CHECK
//     =============================== */

//     const access = await getUserAccess(teacherId);

//     if (!access.studentsAllowed) {
//       return res.status(403).send({
//         error: true,
//         message: "Dashboard subscription required to add students.",
//       });
//     }

//     if (!req.files || !req.files.file)
//       return res.send({ error: true, message: "Excel file required" });

//     const excelFile = req.files.file;
//     const workbook = XLSX.read(excelFile.data, { type: "buffer" });
//     const sheet = workbook.Sheets[workbook.SheetNames[0]];
//     const data = XLSX.utils.sheet_to_json(sheet);

//     /* ===============================
//        📊 STUDENT LIMIT CALCULATION
//     =============================== */

//     const currentStudentsCount = await Users.countDocuments({
//       createdBy: teacherId,
//       userType: "student",
//     });

//     const studentsFromExcel = data.length;

//     const remainingSlots =
//       access.type === "UNLIMITED"
//         ? Infinity
//         : access.studentsLimit - currentStudentsCount;

//     if (remainingSlots <= 0) {
//       return res.status(403).send({
//         error: true,
//         message: `Student limit reached. Maximum allowed: ${access.studentsLimit}`,
//       });
//     }

//     if (studentsFromExcel > remainingSlots) {
//       return res.status(403).send({
//         error: true,
//         message: `You can only add ${remainingSlots} more students. 
// Upgrade your plan to add more.`,
//       });
//     }

//     /* ===============================
//        🧠 GRADE MAPPING
//     =============================== */

//     const getGradeName = (cls) => {
//       const num = parseInt(cls);
//       if (!isNaN(num)) return `${num}th Standard`;
//       if (cls.toString().toUpperCase() === "UG") return "UG";
//       if (cls.toString().toUpperCase() === "PG") return "PG";
//       return "Unknown";
//     };

//     let createdUsers = [];

//     for (const row of data) {
//       const { School, Year, Class, Section, ["Roll No."]: RollNo, Country } = row;
//       if (!School || !Year || !Class || !Section || !RollNo) continue;

//       const schoolCode = School.trim().toUpperCase().slice(0, 3);
//       const yearCode = Year.toString().padStart(2, "0");
//       const classCode = Class.toString().padStart(2, "0");
//       const sectionCode = Section.trim().toUpperCase().slice(0, 1);
//       const rollCode = RollNo.toString().padStart(3, "0");

//       const username = `${schoolCode}${yearCode}${classCode}${sectionCode}${rollCode}`;

//       const exists = await Users.findOne({ username: username.toLowerCase() });
//       if (exists) continue;

//       const randomPassword = generateRandomPassword();
//       const passwordHash = await bcrypt.hash(randomPassword, 12);

//       const gradeName = getGradeName(Class);
//       const countryCode = Country?.trim().toUpperCase() || "IN";

//       const newUser = new Users({
//         username: username.toLowerCase(),
//         password: passwordHash,
//         plain_password: randomPassword,
//         userType: "student",
//         createdBy: teacherId,
//         grade: gradeName,
//         country: countryCode,
//         classInfo: {
//           school: schoolCode,
//           year: yearCode,
//           class: classCode,
//           section: sectionCode,
//           rollNo: rollCode,
//           country: countryCode,
//         },
//         is_verify: 1,
//       });

//       const saved = await newUser.save();

//       createdUsers.push({
//         username,
//         password: randomPassword,
//         id: saved._id,
//       });
//     }

//     return res.send({
//       error: false,
//       message: `${createdUsers.length} students added successfully`,
//       data: createdUsers,
//     });

//   } catch (e) {
//     console.error(e);
//     return res.send({ error: true, message: e.message });
//   }
// };


const bulkRegister = async (req, res) => {
  try {

    const teacherId = req.user?.login_data?._id;

    if (!teacherId) {
      return res.status(403).send({
        error: true,
        message: "Unauthorized"
      });
    }

    /* ===============================
       🔐 SUBSCRIPTION CHECK
    =============================== */

    const access = await getUserAccess(teacherId);

    if (!access.studentsAllowed) {
      return res.status(403).send({
        error: true,
        message: "Dashboard subscription required to add students.",
      });
    }

    if (!req.files || !req.files.file) {
      return res.send({
        error: true,
        message: "Excel file required"
      });
    }

    const excelFile = req.files.file;
    const workbook = XLSX.read(excelFile.data, { type: "buffer" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet);

    /* ===============================
       📊 STUDENT LIMIT CALCULATION
    =============================== */

    const currentStudentsCount = await Users.countDocuments({
      createdBy: teacherId,
      userType: "student"
    });

    const studentsFromExcel = data.length;

    const remainingSlots =
      access.type === "UNLIMITED"
        ? Infinity
        : access.studentsLimit - currentStudentsCount;

    if (remainingSlots <= 0) {
      return res.status(403).send({
        error: true,
        message: `Student limit reached. Maximum allowed: ${access.studentsLimit}`
      });
    }

    if (studentsFromExcel > remainingSlots) {
      return res.status(403).send({
        error: true,
        message: `You can only add ${remainingSlots} more students. Upgrade your plan to add more.`
      });
    }

    /* ===============================
       🧠 GRADE MAPPING
    =============================== */

    const getGradeName = (cls) => {
      const num = parseInt(cls);
      if (!isNaN(num)) return `${num}th Standard`;
      if (cls.toString().toUpperCase() === "UG") return "UG";
      if (cls.toString().toUpperCase() === "PG") return "PG";
      return "Unknown";
    };

    let createdUsers = [];
    let linkedStudents = [];

    for (const row of data) {

      const { School, Year, Class, Section, ["Roll No."]: RollNo, Country } = row;

      if (!School || !Year || !Class || !Section || !RollNo) continue;

      const schoolCode = School.trim().toUpperCase().slice(0, 3);
      const yearCode = Year.toString().padStart(2, "0");
      const classCode = Class.toString().padStart(2, "0");
      const sectionCode = Section.trim().toUpperCase().slice(0, 1);
      const rollCode = RollNo.toString().padStart(3, "0");

      const username = `${schoolCode}${yearCode}${classCode}${sectionCode}${rollCode}`.toLowerCase();

      const gradeName = getGradeName(Class);
      const countryCode = Country?.trim().toUpperCase() || "IN";

      /* ===============================
         🔍 CHECK STUDENT EXISTS
      =============================== */

      const exists = await Users.findOne({ username });

      if (exists) {

        // teacher ko existing student me add karo
        await Users.updateOne(
          { _id: exists._id },
          { $addToSet: { createdBy: teacherId } }
        );

        linkedStudents.push({
          username,
          id: exists._id
        });

        continue;
      }

      /* ===============================
         🆕 CREATE NEW STUDENT
      =============================== */

      const randomPassword = generateRandomPassword();
      const passwordHash = await bcrypt.hash(randomPassword, 12);

      const newUser = new Users({
        username,
        password: passwordHash,
        plain_password: randomPassword,
        userType: "student",
        createdBy: [teacherId], // important
        grade: gradeName,
        country: countryCode,
        classInfo: {
          school: schoolCode,
          year: yearCode,
          class: classCode,
          section: sectionCode,
          rollNo: rollCode,
          country: countryCode,
        },
        is_verify: 1,
      });

      const saved = await newUser.save();

      createdUsers.push({
        username,
        password: randomPassword,
        id: saved._id,
      });
    }

    return res.send({
      error: false,
      message: "Bulk upload completed",
      createdStudents: createdUsers.length,
      linkedExistingStudents: linkedStudents.length,
      data: {
        newStudents: createdUsers,
        existingLinked: linkedStudents
      }
    });

  } catch (e) {
    console.error(e);
    return res.send({
      error: true,
      message: e.message
    });
  }
};

const addSingleStudent = async (req, res) => {
  try {

    const teacherId = req.user?.login_data?._id;

    if (!teacherId) {
      return res.status(403).send({
        error: true,
        message: "Unauthorized"
      });
    }

    const { School, Year, Class, Section, RollNo, Country } = req.body;

    if (!School || !Year || !Class || !Section || !RollNo) {
      return res.send({
        error: true,
        message: "All fields are required"
      });
    }

    /* ===============================
       🔐 SUBSCRIPTION CHECK
    =============================== */

    const access = await getUserAccess(teacherId);

    if (!access.studentsAllowed) {
      return res.status(403).send({
        error: true,
        message: "Dashboard subscription required to add students.",
      });
    }

    const currentStudentsCount = await Users.countDocuments({
      createdBy: teacherId,
      userType: "student",
    });

    if (
      access.type !== "UNLIMITED" &&
      currentStudentsCount >= access.studentsLimit
    ) {
      return res.status(403).send({
        error: true,
        message: `Student limit reached. Maximum allowed: ${access.studentsLimit}`,
      });
    }

    /* ===============================
       🧠 USERNAME GENERATION LOGIC
    =============================== */

    const schoolCode = School.trim().toUpperCase().slice(0, 3);
    const yearCode = Year.toString().padStart(2, "0");
    const classCode = Class.toString().padStart(2, "0");
    const sectionCode = Section.trim().toUpperCase().slice(0, 1);
    const rollCode = RollNo.toString().padStart(3, "0");

    const username = `${schoolCode}${yearCode}${classCode}${sectionCode}${rollCode}`.toLowerCase();

    const countryCode = Country?.toUpperCase() || "IN";

    /* ===============================
       🔍 CHECK IF STUDENT EXISTS
    =============================== */

    const exists = await Users.findOne({ username });

    if (exists) {

      // check agar teacher already assigned hai
      if (exists.createdBy.includes(teacherId)) {
        return res.send({
          error: true,
          message: "Student already added by you"
        });
      }

      // teacher add karo existing student me
      await Users.updateOne(
        { _id: exists._id },
        { $addToSet: { createdBy: teacherId } }
      );

      return res.send({
        error: false,
        message: "Student linked to your classroom successfully",
        data: {
          username: exists.username,
          id: exists._id
        }
      });
    }

    /* ===============================
       🆕 CREATE NEW STUDENT
    =============================== */

    const randomPassword = generateRandomPassword();
    const passwordHash = await bcrypt.hash(randomPassword, 12);

    const newUser = new Users({
      username,
      password: passwordHash,
      plain_password: randomPassword,
      userType: "student",
      createdBy: [teacherId], // ✅ array
      grade: `${Class}th Standard`,
      country: countryCode,
      classInfo: {
        school: schoolCode,
        year: yearCode,
        class: classCode,
        section: sectionCode,
        rollNo: rollCode,
        country: countryCode,
      },
      is_verify: 1,
    });

    const saved = await newUser.save();

    return res.send({
      error: false,
      message: "Student added successfully",
      data: {
        username,
        password: randomPassword,
        id: saved._id,
      },
    });

  } catch (e) {
    console.error(e);
    return res.send({
      error: true,
      message: e.message
    });
  }
};


const getStudentsList = async (req, res) => {
  try {
    const teacherId = req.user?.login_data?._id;

    if (!teacherId) {
      return res.status(403).send({
        error: true,
        message: "Unauthorized",
      });
    }

    const students = await Users.find(
      {
        createdBy: { $in: [teacherId] }, // ✅ array support
        userType: "student",
      },
      {
        password: 0, // hide hashed password
      }
    ).sort({ createdAt: -1 });

    return res.send({
      error: false,
      message: "Students fetched successfully",
      count: students.length,
      data: students,
    });

  } catch (e) {
    console.error(e);
    return res.send({
      error: true,
      message: e.message,
    });
  }
};


const resetStudentPassword = async (req, res) => {
  try {

    const { studentId } = req.body;
    const teacherId = req.user?.login_data?._id;

    if (!studentId) {
      return res.send({
        error: true,
        message: "Student ID required"
      });
    }

    const student = await Users.findOne({
      _id: studentId,
      createdBy: { $in: [teacherId] }, // ✅ array support
      userType: "student"
    });

    if (!student) {
      return res.send({
        error: true,
        message: "Student not found or unauthorized"
      });
    }

    const newPassword = Math.random().toString(36).slice(-8);
    const passwordHash = await bcrypt.hash(newPassword, 12);

    await Users.updateOne(
      { _id: studentId },
      {
        $set: {
          password: passwordHash,
          plain_password: newPassword
        }
      }
    );

    return res.send({
      error: false,
      message: "Password reset successfully",
      username: student.username,
      newPassword
    });

  } catch (e) {
    console.error(e);
    return res.send({
      error: true,
      message: e.message
    });
  }
};


const removeStudent = async (req, res) => {
  try {
    const { studentId } = req.body;
    const teacherId = req.user?.login_data?._id;

    if (!studentId)
      return res.send({ error: true, message: "Student ID required" });

    const student = await Users.findOne({
      _id: studentId,
      createdBy: { $in: [teacherId] },
      userType: "student",
    });

    if (!student)
      return res.send({ error: true, message: "Student not found or unauthorized" });

    await Users.updateOne(
      { _id: studentId },
      { $pull: { createdBy: teacherId } }
    );

    return res.send({
      error: false,
      message: "Student removed from your classroom successfully",
    });

  } catch (e) {
    console.error(e);
    return res.send({ error: true, message: e.message });
  }
};

const removeAllStudents = async (req, res) => {
  try {
    const { filter } = req.body;
    const teacherId = req.user?.login_data?._id;

    if (!teacherId)
      return res.status(403).send({ error: true, message: "Unauthorized" });

    let query = {
      createdBy: { $in: [teacherId] },
      userType: "student",
    };

    if (filter && filter !== "All") {
      const [school, year, className, section] = filter.split("-");

      query["classInfo.school"] = school;
      query["classInfo.year"] = year;
      query["classInfo.class"] = className;
      query["classInfo.section"] = section;
    }

    const result = await Users.updateMany(
      query,
      { $pull: { createdBy: teacherId } }
    );

    return res.send({
      error: false,
      message: `${result.modifiedCount} students removed from classroom`,
    });

  } catch (e) {
    console.error(e);
    return res.send({ error: true, message: e.message });
  }
};

const deleteStudent = async (req, res) => {
  try {

    const { studentId } = req.body;

    const deleted = await Users.findOneAndDelete({
      _id: studentId,
      userType: "student"
    });

    if (!deleted)
      return res.send({ error: true, message: "Student not found" });

    res.send({
      error: false,
      message: "Student permanently deleted"
    });

  } catch (e) {
    res.send({ error: true, message: e.message });
  }
};

const deleteAllStudents = async (req, res) => {
  try {

    const { filter } = req.body;

    let query = { userType: "student" };

    if (filter && filter !== "All") {
      const [school, year, className, section] = filter.split("-");

      query["classInfo.school"] = school;
      query["classInfo.year"] = year;
      query["classInfo.class"] = className;
      query["classInfo.section"] = section;
    }

    const result = await Users.deleteMany(query);

    res.send({
      error: false,
      message: `${result.deletedCount} students permanently deleted`
    });

  } catch (e) {
    res.send({ error: true, message: e.message });
  }
};




const getStudentTeachers = async (req, res) => {
  try {
    const studentId = req.user?.login_data?._id;

    if (!studentId) {
      return res.status(401).send({
        error: true,
        message: "Unauthorized",
      });
    }

    const student = await Users.findById(studentId);

    if (!student) {
      return res.send({
        error: true,
        message: "Student not found",
      });
    }

    if (!student.createdBy) {
      return res.send({
        error: false,
        message: "No teacher linked with this student",
        data: []
      });
    }

    // array bana rahe hai future compatibility ke liye
    const teacherIds = Array.isArray(student.createdBy)
      ? student.createdBy
      : [student.createdBy];

    const teachers = await Users.find(
      { _id: { $in: teacherIds } },
      "firstname lastname username email profile_pic"
    );

    const teacherData = teachers.map((t) => ({
      teacherId: t._id,
      firstname: t.firstname,
      lastname: t.lastname,
      username: t.username,
      email: t.email,
      profile_pic: t.profile_pic || ""
    }));

    return res.send({
      error: false,
      message: "Teachers fetched successfully",
      data: teacherData
    });

  } catch (e) {
    return res.send({
      error: true,
      message: e.message
    });
  }
};

const addStudentByUsername = async (req, res) => {
  try {

    const teacherId = req.user?.login_data?._id;
    const { username } = req.body;

    if (!teacherId) {
      return res.status(403).send({
        error: true,
        message: "Unauthorized"
      });
    }

    if (!username) {
      return res.send({
        error: true,
        message: "Username is required"
      });
    }

    // student find karo
    const student = await Users.findOne({
      username: username.toLowerCase(),
      userType: "student"
    });

    if (!student) {
      return res.send({
        error: true,
        message: "Student not found"
      });
    }

    // check agar teacher already assigned hai
    if (student.createdBy.includes(teacherId)) {
      return res.send({
        error: true,
        message: "Student already added by you"
      });
    }

    // Student limit (free library plan me 20). Sirf tab jab plan me number wali limit ho,
    // baaki plans ka behaviour pehle jaisa.
    const access = await getUserAccess(teacherId);
    if (access.type !== "UNLIMITED" && Number.isFinite(access.studentsLimit)) {
      const currentStudentsCount = await Users.countDocuments({
        createdBy: teacherId,
        userType: "student",
      });

      if (currentStudentsCount >= access.studentsLimit) {
        return res.status(403).send({
          error: true,
          message: `Student limit reached. Maximum allowed: ${access.studentsLimit}`,
        });
      }
    }

    // teacher add karo existing student me
    await Users.updateOne(
      { _id: student._id },
      { $addToSet: { createdBy: teacherId } }
    );

    return res.send({
      error: false,
      message: "Student added to classroom successfully",
      data: {
        studentId: student._id,
        username: student.username
      }
    });

  } catch (e) {
    console.error(e);
    return res.send({
      error: true,
      message: e.message
    });
  }
};



module.exports = {
  signupWithUsername, loginWithUsername, bulkRegister, addSingleStudent, getStudentsList,
  resetStudentPassword, deleteStudent, deleteAllStudents, getStudentTeachers, addStudentByUsername,
  removeAllStudents, removeStudent
}