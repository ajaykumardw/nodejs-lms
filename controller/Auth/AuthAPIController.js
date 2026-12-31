require('dotenv').config()
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const User = require('../../model/User')
const validate = require('../../util/validation')
const LogSession = require('../../model/LoginSession')
const BlacklistedToken = require('../../model/BlacklistedToken')
const { hash, normalizeEmail, decrypt } = require('../../util/encryption')
const { errorResponse, successResponse } = require('../../util/response')

const LearnerPoints = require('../../util/earnPoints')

const jwtSecretKey = process.env.JWT_SECRET
const expireTime = Number(process.env.token_expire_time)

exports.postAPILogIn = async (req, res, next) => {
  try {
    if (!validate(req, res)) return

    let company_logo = ''

    const { email, password } = req.body

    let user = null

    // First, try login using email.
    // Email is normalized and hashed.
    if (email) {
      const normalizedEmail = normalizeEmail(email)

      user = await User.findOne({
        email_hash: hash(normalizedEmail)
      })

      console.log("Data", normalizeEmail, has(normalizeEmail), email)

    }

    // If no email user is found, try the same input as an active code.
    // Code is NOT normalized or hashed.
    if (!user && email) {
      user = await User.findOne({
        codes: {
          $elemMatch: {
            type: 'active',
            code: email
          }
        }
      })
    }

    if (!user) {
      return errorResponse(
        res,
        'A user with this email or employee ID cannot be found!',
        {},
        401
      )
    }

    if (!user.status) {
      return errorResponse(res, 'Your account is deactivated!', {}, 400)
    }

    const isEqual = await bcrypt.compare(password, user.password)

    if (!isEqual) {
      return errorResponse(res, 'Wrong password!', {}, 401)
    }

    const createdBy = user?.created_by
    const userId = user?._id

    if (createdBy && createdBy != '6811ae35704460d978b84eaa') {
      const masterUser = await User.findOne({ _id: createdBy })

      company_logo = masterUser?.photo || ''

      await LearnerPoints(
        '6a1eba182ff5cb1b286b97b4',
        userId,
        null,
        null,
        null,
        true
      )
      await LearnerPoints(
        '6a1eba182ff5cb1b286b97b5',
        userId,
        null,
        null,
        null,
        true
      )
    } else {
      company_logo = user?.photo || ''
    }

    const expiresInSeconds = expireTime * 60 * 60
    const expirationTimestamp = Math.floor(Date.now() / 1000) + expiresInSeconds

    const token = jwt.sign(
      {
        email: user.email,
        userId: user._id.toString()
      },
      jwtSecretKey,
      { expiresIn: `${expireTime}h` }
    )

    const logSession = new LogSession({
      user_id: user._id,
      session_type: '1',
      ip_address: req.ip || '',
      activity_time: Date.now()
    })

    await logSession.save()

    return res.status(200).json({
      status: 'Success',
      statusCode: 200,
      message: 'User logged in successfully!',
      token,
      expiresAt: expirationTimestamp,
      userId: user._id.toString(),
      photo: user.photo || '',
      company_logo: company_logo,
      email: decrypt(user.email),
      name: `${user.first_name} ${user.last_name}`
    })
  } catch (err) {
    return errorResponse(
      res,
      'An internal server error occurred.',
      err.message,
      500
    )
  }
}

exports.postLogOutController = async (req, res, next) => {
  try {
    const userId = req?.userId

    const authHeader = req.get('Authorization')

    if (!authHeader) {
      return errorResponse(
        res,
        'Not authenticated: Missing Authorization header',
        {},
        404
      )
    }

    const token = authHeader.split(' ')[1]

    if (!token) {
      return errorResponse(res, 'Not authenticated: Token missing', {}, 404)
    }

    const decoded = jwt.verify(token, jwtSecretKey)

    const expiresAt = new Date(decoded.exp * 1000)

    await BlacklistedToken.create({
      token,
      expiresAt
    })

    const logSession = new LogSession({
      user_id: userId,
      session_type: '2',
      ip_address: req.ip || '',
      activity_time: Date.now()
    })

    await logSession.save()

    return successResponse(res, 'User logged out successfully')
  } catch (error) {
    next(error)
  }
}
